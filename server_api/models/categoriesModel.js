import baseUrl from "../baseUrl.js";
import { execute } from "../config/db.js";

export default class categoriesModel{
    static async getAllCategories(){
        try{
            // Sửa bảng 'brands' thành 'DanhMuc' và map các cột tương ứng
            const [categories] = await execute(
                'SELECT MaDanhMuc AS id, TenDanhMuc AS name, MoTa AS description, CONCAT(? ,"/uploads/", HinhAnh) AS image_url FROM DanhMuc',
                [baseUrl]
            );
            
            if(categories.length === 0) return [];

            return categories;
        }
        catch(error){
            // Đổi câu thông báo lỗi cho chuẩn xác hơn
            throw new Error("Lỗi lấy danh mục: " + error.message);
        }
    }
}