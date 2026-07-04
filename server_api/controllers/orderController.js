import orderModel from "../models/orderModel.js";

export default class orderController{
    static async createOrder(req, res) {
        try {
            const userId = req.userid; 
            if (!userId) return res.status(401).json({ succeeded: false, message: "Chưa đăng nhập" });

            // 1. Nhận dữ liệu (Đã bổ sung thêm NgayThue và NgayTra để phù hợp với đồ án cho thuê)
            const { fullName, phone, address, city, note, coupon_code, payment_method, order_details, is_buy_now, NgayThue, NgayTra } = req.body;

            // Validate dữ liệu: Bắt buộc khách phải chọn Ngày thuê và Ngày trả
            if (!fullName || !phone || !address || !city || !payment_method || !order_details || is_buy_now === undefined || !NgayThue || !NgayTra) {
                return res.status(400).json({ succeeded: false, message: "Thiếu thông tin giao hàng hoặc chưa chọn Ngày thuê/Ngày trả!" });
            }

            // Kiểm tra logic cơ bản: Ngày trả không thể diễn ra trước ngày thuê
            if (new Date(NgayTra) < new Date(NgayThue)) {
                return res.status(400).json({ succeeded: false, message: "Lỗi: Ngày trả đồ phải sau hoặc bằng ngày thuê!" });
            }

            // Đóng gói dữ liệu kèm theo NgayThue và NgayTra để gửi xuống Database
            const shippingData = { fullName, phone, address, city, note, NgayThue, NgayTra };

            // 2. Đẩy toàn bộ trách nhiệm tính tiền xuống Model (An toàn tuyệt đối)
            const orderId = await orderModel.checkout(userId, shippingData, coupon_code, payment_method, order_details, is_buy_now);

            return res.status(201).json({
                succeeded: true,
                message: "Tạo đơn thuê thành công!",
                order_id: orderId
            });
        } catch (error) {
            return res.status(500).json({
                succeeded: false,
                message: error.message
            });
        }
    }

    static async approveOrder(req,res){
        try{
            const userId = req.userid;
            if(!userId) return res.status(401).json({succeeded: false, message: "Chưa đăng nhập"});
            const orderID = req.params.id;
            if(!orderID) return res.status(400).json({succeeded: false, message: "Thiếu order_ID"});
            const {curStatus} = req.body;
            if(!curStatus) return res.status(400).json({succeeded: false, message: "Thiếu trạng thái đơn hàng"});
            const status = await orderModel.approveOrders(orderID,curStatus);
            if(status === 'cancelled') return res.status(409).json({succeeded: false, message: "Đơn hàng đã bị hủy trước đó"});
            if(!status) return res.status(500).json({succeeded: false, message: "Không thể thay đổi trạng thái đơn hàng do lỗi server"});

            return res.status(200).json({
                succeeded: true,
                message:"Thay đổi trạng thái đơn hàng thành công"
            });
        }
        catch(error){
            return res.status(500).json({
                succeeded: false,
                message: "Lỗi thay đổi trạng thái đơn hàng: "+error.message
            });
        }
    }

    static async getOrderDetail(req,res){
        try{
            const id = req.userid;
            const {orderID} = req.params;
            console.log("DEBUG(getOrderDetail-sever): " + orderID);
            if(!id) return res.status(400).json({succeeded: false, message:"Bạn chưa đăng nhập"});
            if(!orderID)return res.status(400).json({succeeded: false, message: 'Thiếu ID đơn hàng'});

            const order = await orderModel.getOrderDetail(orderID);

            return res.status(200).json({succeeded: true, message:"Lấy chi tiết hóa đơn thành công",
                order: order
            });

        }
        catch(error){
            return res.status(500).json({
                succeeded: false,
                message:"Lỗi lấy chi tiết hóa đơn: "+ error.message
            });
        }
    }
    
    static async getOrders(req,res){
        try{
            const user_id = req.userid;
            const orders = await orderModel.getListOrderByUserID(user_id);
            return res.status(200).json({succeeded: true, message: "Lấy danh sách đơn hàng thành công", orders: orders});
        }
        catch(error){
            return res.status(500).json({succeeded: false, message: "Lỗi lấy lịch sử đơn hàng của người dùng: " + error.message});
        }
    }

    static async getAllOrder(req,res){
        try{
            const orders = await orderModel.getAllOrder();

            return res.status(200).json({
                succeeded: true,
                orders: orders
            });
        }
        catch(error){
            return res.status(500).json({
                succeeded: false,
                message: error.message
            });
        }
    }
    
    static async cancelOrder(req,res){
        try{
            const {order_id} = req.params;

            if(!order_id) return res.status(400).json({succeeded: false ,message: "Thiếu id đơn hàng"});

            const result = await orderModel.cancelOrder(order_id);

            return res.status(200).json({
                succeeded: result,
                message: "Hủy đơn hàng thành công"
            });
        }
        catch(error){
            return res.status(500).json({
                succeeded: false,
                message: "Hủy đơn hàng không thành công: " + error.message
            });
        }
    }
}