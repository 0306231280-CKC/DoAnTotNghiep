/*import { beginTransaction, commitTransaction, rollbackTransaction, execute } from "../config/db.js";
import couponModel from "./couponModel.js";

export default class orderModel{
    // Lấy phí ship từ DB
    static async getShippingFee(city) {
        const [rows] = await execute('SELECT shipping_fee FROM shipping_rates WHERE province LIKE ?', [`%${city}%`]);
        if (rows.length > 0) return parseFloat(rows[0].shipping_fee);
        
        const [defaultRow] = await execute("SELECT shipping_fee FROM shipping_rates WHERE province = 'Khác'");
        return defaultRow.length > 0 ? parseFloat(defaultRow[0].shipping_fee) : 30000;
    }

    
      HÀM ĐẶT ĐƠN THUÊ ĐỒ CẮM TRẠI
    
    static async checkout(userId, shippingData, couponCode, payment_method, orderItems, is_buy_now) {
        const conn = await beginTransaction(); 

        try {
            if (!orderItems || orderItems.length === 0) throw new Error("Danh sách sản phẩm trống!");

            // 1. Tính số ngày thuê đồ
            const dateThue = new Date(shippingData.NgayThue);
            const dateTra = new Date(shippingData.NgayTra);
            const diffTime = Math.abs(dateTra - dateThue);
            const rentalDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) || 1;

            const variantIds = orderItems.map(item => item.product_variant_id);
            const [dbVariants] = await conn.query(
                `SELECT id, price, stock_quantity, product_id FROM product_variants WHERE id IN (?) FOR UPDATE`, [variantIds]
            );

            if (dbVariants.length !== orderItems.length) throw new Error("Sản phẩm không tồn tại hoặc đã bị xóa!");

            const processItems = dbVariants.map(dbItem => {
                const requestedItem = orderItems.find(item => item.product_variant_id === dbItem.id);
                return {
                    product_variant_id: dbItem.id,
                    price: dbItem.price,           
                    stock_quantity: dbItem.stock_quantity, 
                    quantity: requestedItem.quantity 
                };
            });

            // 2. Tính tiền thuê và tiền cọc
            let provisionalTotal = 0; 
            let baseProductValue = 0; 

            for (const item of processItems) {
                if (item.quantity > item.stock_quantity) {
                    throw new Error(`Sản phẩm không đủ hàng (chỉ còn ${item.stock_quantity})`);
                }
                provisionalTotal += parseFloat(item.price) * item.quantity * rentalDays;
                baseProductValue += parseFloat(item.price) * item.quantity;
            }

            const shippingFee = await this.getShippingFee(shippingData.city);
            const TongTienCoc = baseProductValue * 0.3; // Mặc định cọc 30% giá trị đồ

            // Logic tính giảm giá (Nếu có coupon)
            let discountAmount = 0;
            if (couponCode) {
                const coupon = await couponModel.getCouponByCode(couponCode);
                if (coupon && coupon.is_active) {
                    if (coupon.discount_type === 'fixed') {
                        discountAmount = parseFloat(coupon.discount_value);
                    } else {
                        discountAmount = provisionalTotal * (parseFloat(coupon.discount_value) / 100);
                    }
                    await conn.query(`UPDATE coupons SET used_count = used_count + 1 WHERE code = ?`, [couponCode]);
                }
            }

            let TongTienThue = provisionalTotal + shippingFee - discountAmount;
            if (TongTienThue < 0) TongTienThue = 0;

            // Nối địa chỉ và thành phố thành chuỗi DiaChiGiaoHang
            const DiaChiGiaoHang = `${shippingData.address}, ${shippingData.city}`;

            // =======================================================
            // 3. INSERT VÀO BẢNG donthue (KHỚP 100% TÊN CỘT MỚI)
            // =======================================================
            const [orderResult] = await conn.query(
                `INSERT INTO donthue 
                (MaKhachThue, NgayBatDau, NgayKetThuc, DiaChiGiaoHang, GhiChu, TongTienThue, TongTienCoc, PhiGiaoHang, TrangThaiDon, NgayTao) 
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', NOW())`,
                [
                    userId, 
                    shippingData.NgayThue, 
                    shippingData.NgayTra, 
                    DiaChiGiaoHang,
                    shippingData.note, 
                    TongTienThue,
                    TongTienCoc,
                    shippingFee
                ]
            );
            const newOrderId = orderResult.insertId;

            // =======================================================
            // 4. INSERT VÀO BẢNG chitietdonthue
            // =======================================================
            for (const item of processItems) {
                await conn.query(
                    `INSERT INTO chitietdonthue (MaDonThue, MaSanPham, SoLuong) VALUES (?, ?, ?)`,
                    [newOrderId, item.product_variant_id, item.quantity]
                );

                // Cập nhật lại kho hàng
                await conn.query(`UPDATE product_variants SET stock_quantity = stock_quantity - ? WHERE id = ?`, [item.quantity, item.product_variant_id]);
                await conn.query(`UPDATE products SET sold_count = sold_count + ? WHERE id = (SELECT pv.product_id FROM product_variants pv WHERE pv.id = ?)`, [item.quantity, item.product_variant_id]);
            }

            if (!is_buy_now) await conn.query("DELETE FROM carts WHERE user_id = ?", [userId]);

            await commitTransaction(conn);
            return newOrderId;

        } catch (error) {
            await rollbackTransaction(conn);
            throw error; 
        }
    }

    static async orderStatus(order_ID){
        try{
            const [result] = await execute('SELECT TrangThaiDon AS status FROM donthue WHERE MaDonThue = ? LIMIT 1', [order_ID]);
            return result[0] ?? null;
        }catch(error){
            throw new Error('Lỗi lấy trạng thái: ' + error.message);
        }
    }

    static async approveOrders(order_ID, status){
        try{
            const [result] = await execute('UPDATE donthue SET TrangThaiDon = ? WHERE MaDonThue = ?', [status, order_ID]);
            return result.affectedRows > 0;
        } catch(error){
            throw new Error('Lỗi cập nhật đơn: ' + error.message);
        }
    }

    static async getOrderDetail(order_ID){
        try {
            const [orderDetail] = await execute(`
                SELECT ct.MaChiTietDon, d.MaDonThue, d.MaKhachThue, d.DiaChiGiaoHang, d.GhiChu, d.TongTienThue, d.TongTienCoc, d.TrangThaiDon as status, d.NgayTao, d.NgayBatDau, d.NgayKetThuc, ct.MaSanPham, ct.SoLuong
                FROM donthue d
                JOIN chitietdonthue ct ON d.MaDonThue = ct.MaDonThue 
                WHERE d.MaDonThue = ?`, [order_ID]);
            return orderDetail;
        } catch(error){
            throw new Error('Lỗi lấy chi tiết: ' + error.message);
        }
    }

    static async getListOrderByUserID(user_id){
        try {
            const [listOrder] = await execute(`SELECT * FROM donthue WHERE MaKhachThue = ?`, [user_id]);
            return listOrder;
        } catch(error){
            throw new Error('Lỗi danh sách đơn: ' + error.message);
        }
    }

    static async getAllOrder(){
        try {
            const [orders] = await execute(`SELECT * FROM donthue`);
            return orders;
        } catch(error){
            throw new Error("Lỗi lấy danh sách hóa đơn: " + error.message);
        }
    }

    static async cancelOrder(order_id){
        const conn = await beginTransaction();
        try {
            const [order] = await conn.query("SELECT TrangThaiDon AS status FROM donthue WHERE MaDonThue = ?", [order_id]);
            if (order.length === 0) throw new Error("Không tìm thấy đơn");
            if (order[0].status === 'cancelled' || order[0].status === 'delivered') throw new Error('Đơn đã hủy hoặc hoàn tất');

            const [order_items] = await conn.query('SELECT MaSanPham as product_variant_id, SoLuong as quantity FROM chitietdonthue WHERE MaDonThue = ?', [order_id]);

            for (var item of order_items) {
                await conn.query('UPDATE product_variants SET stock_quantity = stock_quantity + ? WHERE id = ?', [item.quantity, item.product_variant_id]);
            }

            await conn.query("UPDATE donthue SET TrangThaiDon = 'cancelled' WHERE MaDonThue = ?", [order_id]);
            await commitTransaction(conn);
            return true;
        } catch(error){
            await rollbackTransaction(conn);
            throw new Error('Lỗi hủy đơn (' + error.message + ')');
        }
    }
}*/



import { beginTransaction, commitTransaction, rollbackTransaction, execute } from "../config/db.js";
import couponModel from "./couponModel.js"; 

export default class orderModel {
    /**
     * TỰ ĐỘNG TÍNH PHÍ SHIP THEO TỈNH THÀNH (Bỏ qua lỗi thiếu bảng database)
     */
    static async getShippingFee(city) {
        if (!city) return 30000;
        const normalizedCity = city.toLowerCase();
        
        if (normalizedCity.includes("hồ chí minh") || normalizedCity.includes("hcm")) {
            return 20000; // Nội thành HCM: 20k
        } else if (normalizedCity.includes("hà nội")) {
            return 35000; // Hà Nội: 35k
        }
        return 30000; // Các tỉnh thành khác mặc định 30k
    }

    /**
     * HÀM ĐẶT ĐƠN THUÊ ĐỒ CẮM TRẠI
     */
    static async checkout(userId, shippingData, couponCode, payment_method, orderItems, is_buy_now) {
        const conn = await beginTransaction(); 

        try {
            if (!orderItems || orderItems.length === 0) throw new Error("Danh sách sản phẩm trống!");

            // 1. Tính số ngày thuê đồ
            const dateThue = new Date(shippingData.NgayThue);
            const dateTra = new Date(shippingData.NgayTra);
            const rentalDays = Math.ceil(Math.abs(dateTra - dateThue) / (1000 * 60 * 60 * 24)) || 1; 

            const variantIds = orderItems.map(item => item.product_variant_id);
            
            // Lấy thông tin giá từ bảng sanpham 
            const [dbVariants] = await conn.query(
                `SELECT MaSanPham as id, GiaThueTheoNgay as price 
                 FROM sanpham 
                 WHERE MaSanPham IN (?) FOR UPDATE`, 
                [variantIds]
            );

            if (dbVariants.length !== orderItems.length) {
                throw new Error("Một số sản phẩm không tồn tại hoặc đã bị xóa!");
            }

            const processItems = dbVariants.map(dbItem => {
                const requestedItem = orderItems.find(item => item.product_variant_id === dbItem.id);
                return {
                    product_variant_id: dbItem.id,
                    price: dbItem.price,           
                    quantity: requestedItem.quantity 
                };
            });

            // 2. Tính tổng tiền thuê gốc
            let provisionalTotal = 0; 
            let baseProductValue = 0; 

            for (const item of processItems) {
                provisionalTotal += parseFloat(item.price) * item.quantity * rentalDays;
                baseProductValue += parseFloat(item.price) * item.quantity;
            }

            const shippingFee = await this.getShippingFee(shippingData.city);

            // =========================================================
            // 🌟 ĐÃ TINH CHỈNH: TIỀN CỌC THẾ CHÂN HỢP LÝ CHO THUÊ ĐỒ NGẮN HẠN
            // Tính bằng 50% tổng số tiền thuê sản phẩm (Thuê càng nhiều/đồ càng đắt thì cọc càng cao)
            // =========================================================
            const TienCoc = provisionalTotal * 0.5; 

            // =========================================================
            // 🌟 LOGIC TỰ ĐỘNG TÍNH HOA HỒNG THEO SỐ NGÀY THUÊ CỦA CÔ GIÁO
            // =========================================================
            let PhanTramHoaHong = 0;
            if (rentalDays < 3) {
                PhanTramHoaHong = 5;  // Thuê dưới 3 ngày: hoa hồng 5%
            } else if (rentalDays >= 3 && rentalDays <= 7) {
                PhanTramHoaHong = 10; // Thuê từ 3 đến 7 ngày: hoa hồng 10%
            } else {
                PhanTramHoaHong = 15; // Thuê trên 7 ngày: hoa hồng 15%
            }
            // Tiền hoa hồng = Tổng tiền thuê gốc * phần trăm hoa hồng
            let TienHoaHong = provisionalTotal * (PhanTramHoaHong / 100);

            // Logic Coupon mã giảm giá
            let discountAmount = 0;
            if (couponCode) {
                const coupon = await couponModel.getCouponByCode(couponCode);
                if (coupon && coupon.is_active) {
                    if (coupon.discount_type === 'fixed') {
                        discountAmount = parseFloat(coupon.discount_value);
                    } else {
                        discountAmount = provisionalTotal * (parseFloat(coupon.discount_value) / 100);
                    }
                    await conn.query(`UPDATE coupons SET used_count = used_count + 1 WHERE code = ?`, [couponCode]);
                }
            }

            // Tổng thanh toán của khách = Tiền thuê + Ship - Giảm giá (Không cộng gộp tiền cọc thế chân vì tiền này trả lại sau)
            let finalTotal = provisionalTotal + shippingFee - discountAmount;
            if (finalTotal < 0) finalTotal = 0;

            const DiaChiGiaoHang = `${shippingData.address}, ${shippingData.city}`;

            // =========================================================
            // 🛠️ ĐÃ SỬA CÁC CỘT NULL: Đưa payment_method vào đúng PhuongThucGiaoNhan
            // =========================================================
            const [orderResult] = await conn.query(
                `INSERT INTO donthue (
                    MaKhachThue, NgayBatDau, NgayKetThuc, PhuongThucGiaoNhan, 
                    DiaChiGiaoHang, GhiChu, NgayGui, TongTienThue, 
                    TongTienCoc, PhiGiaoHang, TrangThaiDon, NgayTao, 
                    PhanTramHoaHong, TienHoaHong
                ) 
                 VALUES (?, ?, ?, ?, ?, ?, NOW(), ?, ?, ?, 'pending', NOW(), ?, ?)`,
                [
                    userId, 
                    shippingData.NgayThue, 
                    shippingData.NgayTra, 
                    payment_method, // Đã fix cột bị null phương thức thanh toán/giao nhận
                    DiaChiGiaoHang,
                    shippingData.note, 
                    finalTotal,
                    TienCoc,       // Số tiền cọc mới (50% tiền thuê)
                    shippingFee,
                    PhanTramHoaHong, 
                    TienHoaHong      
                ]
            );
            const newOrderId = orderResult.insertId;

            // 4. INSERT VÀO BẢNG chitietdonthue
            for (const item of processItems) {
                await conn.query(
                    `INSERT INTO chitietdonthue (MaDonThue, MaSanPham, SoLuong) VALUES (?, ?, ?)`,
                    [newOrderId, item.product_variant_id, item.quantity]
                );
            }

            if (!is_buy_now) await conn.query("DELETE FROM carts WHERE user_id = ?", [userId]);

            await commitTransaction(conn);
            return newOrderId;

        } catch (error) {
            await rollbackTransaction(conn);
            throw error; 
        }
    }

    static async cancelOrder(order_id){
        const conn = await beginTransaction();
        try {
            const [order] = await conn.query("SELECT TrangThaiDon AS status FROM donthue WHERE MaDonThue = ?", [order_id]);
            if (order.length === 0) throw new Error("Không tìm thấy đơn thuê");
            
            // Khách chỉ được hủy khi đơn đang chờ duyệt. Nếu đã duyệt, đã giao hoặc hoàn tất thì không được hủy.
            if (order[0].status !== 'pending') {
                throw new Error('Chỉ có thể hủy đơn khi đang chờ duyệt. Đơn của bạn đã được xử lý!');
            }

            // Cập nhật trạng thái thành 'cancelled' (Không cần hoàn kho vì bảng sanpham không quản lý kho bằng số lượng)
            await conn.query("UPDATE donthue SET TrangThaiDon = 'cancelled' WHERE MaDonThue = ?", [order_id]);
            
            await commitTransaction(conn);
            return true;
        } catch(error){
            await rollbackTransaction(conn);
            throw new Error('Lỗi hủy đơn thuê: ' + error.message);
        }
    }

    /**
     * HÀM KIỂM TRA TRẠNG THÁI ĐƠN
     */
    static async orderStatus(order_ID){
        try{
            const [result] = await execute('SELECT TrangThaiDon AS status FROM donthue WHERE MaDonThue = ? LIMIT 1', [order_ID]);
            return result[0] ?? null;
        }catch(error){
            throw new Error('Lỗi lấy trạng thái: ' + error.message);
        }
    }

    /**
     * HÀM DUYỆT ĐƠN (Dành cho Admin duyệt thủ công nếu cần)
     */
    static async approveOrders(order_ID, status){
        try{
            const [result] = await execute('UPDATE donthue SET TrangThaiDon = ? WHERE MaDonThue = ?', [status, order_ID]);
            return result.affectedRows > 0;
        } catch(error){
            throw new Error('Lỗi cập nhật đơn: ' + error.message);
        }
    }

    /**
     * HÀM XEM CHI TIẾT ĐƠN THUÊ (Đã JOIN bảng sanpham để lấy Tên đồ cắm trại)
     */
    static async getOrderDetail(order_ID){
        try {
            const [orderDetail] = await execute(`
                SELECT 
                    d.MaDonThue, d.MaKhachThue, d.DiaChiGiaoHang, d.PhuongThucGiaoNhan, d.GhiChu, 
                    d.NgayBatDau, d.NgayKetThuc, d.NgayTraThucTe,
                    d.TongTienThue, d.TongTienCoc, d.PhiGiaoHang, 
                    d.PhanTramHoaHong, d.TienHoaHong, d.SoTienCocHoanTra, d.TienPhat, -- 🌟 ĐÃ SỬA Ở ĐÂY
                    d.TrangThaiDon as status, d.TrangThaiGiaoHang, d.NgayTao,
                    ct.MaChiTietDon, ct.MaSanPham, ct.SoLuong,
                    sp.TenSanPham, sp.GiaThueTheoNgay
                FROM donthue d
                JOIN chitietdonthue ct ON d.MaDonThue = ct.MaDonThue 
                JOIN sanpham sp ON ct.MaSanPham = sp.MaSanPham
                WHERE d.MaDonThue = ?
            `, [order_ID]);
            return orderDetail;
        } catch(error){
            throw new Error('Lỗi lấy chi tiết đơn: ' + error.message);
        }
    }

    /**
     * LẤY DANH SÁCH ĐƠN CỦA 1 KHÁCH HÀNG (Sắp xếp mới nhất lên đầu)
     */
    static async getListOrderByUserID(user_id){
        try {
            const [listOrder] = await execute(`SELECT * FROM donthue WHERE MaKhachThue = ? ORDER BY NgayTao DESC`, [user_id]);
            return listOrder;
        } catch(error){
            throw new Error('Lỗi lấy danh sách đơn của khách: ' + error.message);
        }
    }

    /**
     * LẤY TẤT CẢ ĐƠN THUÊ TRÊN HỆ THỐNG (Sắp xếp mới nhất lên đầu)
     */
    static async getAllOrder(){
        try {
            const [orders] = await execute(`SELECT * FROM donthue ORDER BY NgayTao DESC`);
            return orders;
        } catch(error){
            throw new Error("Lỗi lấy tất cả đơn thuê: " + error.message);
        }
    }
}