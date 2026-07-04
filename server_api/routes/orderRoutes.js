import { Router } from "express";
import auth from "../middleware/auth.js";
import orderController from "../controllers/orderController.js";

const orderRoutes = Router();
const authOrderRoutes = Router();
authOrderRoutes.use(auth);

/**
 * @swagger
 * tags:
 * - name: Orders
 * description: Quản lý đơn hàng (Thuê đồ ngắn hạn)
 */

/**
 * @swagger
 * /orders:
 * post:
 * summary: Tạo đơn thuê đồ mới (Checkout)
 * description: API xử lý đặt đồ thuê. Tính toán giá tiền thuê, phí ship, và tiền cọc được thực hiện phía server để bảo mật.
 * tags: [Orders]
 * security:
 * - bearerAuth: []
 * requestBody:
 * required: true
 * content:
 * application/json:
 * schema:
 * type: object
 * required:
 * - fullName
 * - phone
 * - address
 * - city
 * - payment_method
 * - order_details
 * - is_buy_now
 * properties:
 * fullName:
 * type: string
 * example: "Nguyễn Văn Khách"
 * phone:
 * type: string
 * example: "0901234567"
 * address:
 * type: string
 * description: Địa chỉ cụ thể (số nhà, đường)
 * example: "123 Đường Cắm Trại"
 * city:
 * type: string
 * example: "Hồ Chí Minh"
 * note:
 * type: string
 * example: "Giao lều trước 8h sáng giùm em nha"
 * coupon_code:
 * type: string
 * description: Mã giảm giá (nếu có)
 * example: "SUMMER2024"
 * payment_method:
 * type: string
 * enum:
 * - COD
 * - VNPAY
 * - MOMO
 * example: "COD"
 * is_buy_now:
 * type: boolean
 * description: "true: Thuê ngay | false: Thuê từ giỏ hàng"
 * example: false
 * order_details:
 * type: array
 * description: Danh sách đồ cần thuê
 * items:
 * type: object
 * required:
 * - product_variant_id
 * - quantity
 * properties:
 * product_variant_id:
 * type: integer
 * example: 1
 * quantity:
 * type: integer
 * example: 2
 * responses:
 * 201:
 * description: Đặt thuê thành công
 * content:
 * application/json:
 * schema:
 * type: object
 * properties:
 * succeeded:
 * type: boolean
 * example: true
 * message:
 * type: string
 * example: "Tạo đơn thuê thành công"
 * order_id:
 * type: integer
 * example: 1
 * 400:
 * description: Thiếu thông tin hoặc dữ liệu không hợp lệ
 * 401:
 * description: Chưa đăng nhập (Không có Token)
 * 500:
 * description: Lỗi Server
 */
authOrderRoutes.post('/', orderController.createOrder);

/**
 * @swagger
 * /orders/user:
 * get:
 * summary: Lấy lịch sử thuê đồ của người dùng
 * tags:
 * - Orders
 * security:
 * - bearerAuth: []
 * responses:
 * 200:
 * description: Lấy danh sách đơn thuê thành công
 * 401:
 * description: Chưa đăng nhập
 * 500:
 * description: Lỗi server
 */
authOrderRoutes.get('/user', orderController.getOrders);

/**
 * @swagger
 * /orders/{orderID}:
 * get:
 * summary: Lấy chi tiết đơn thuê theo ID
 * tags:
 * - Orders
 * security:
 * - bearerAuth: []
 * parameters:
 * - in: path
 * name: orderID
 * required: true
 * schema:
 * type: integer
 * description: ID của đơn thuê cần xem chi tiết
 * example: 1
 * responses:
 * 200:
 * description: Lấy chi tiết đơn thuê thành công
 * 400:
 * description: Thiếu ID đơn hoặc ID không hợp lệ
 * 401:
 * description: Chưa đăng nhập
 * 404:
 * description: Không tìm thấy đơn thuê
 * 500:
 * description: Lỗi server
 */
authOrderRoutes.get('/:orderID', orderController.getOrderDetail);

/**
 * @swagger
 * /orders/cancel/{order_id}:
 * delete:
 * summary: Hủy đơn thuê đồ
 * description: Hủy đơn thuê dựa trên ID (Chỉ được hủy khi đang chờ duyệt).
 * tags: [Orders]
 * security:
 * - bearerAuth: []
 * parameters:
 * - in: path
 * name: order_id
 * required: true
 * description: ID của đơn thuê cần hủy
 * schema:
 * type: integer
 * responses:
 * 200:
 * description: Hủy đơn thuê thành công
 * 400:
 * description: Thiếu thông tin đầu vào (ID đơn hàng)
 * 500:
 * description: Lỗi máy chủ nội bộ
 */
authOrderRoutes.delete('/cancel/:order_id', orderController.cancelOrder);

orderRoutes.use('/', authOrderRoutes);
export default orderRoutes;