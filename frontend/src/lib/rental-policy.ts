export interface PolicyClause {
  id: string;
  number: string;
  title: string;
  summary: string;
  items: string[];
}

export interface DamageFeePolicyRow {
  label: string;
  feeText: string;
  severityLabel: string;
  note: string;
}

export const RENTAL_POLICY_VERSION = "v1.0";
export const RENTAL_POLICY_EFFECTIVE_DATE = "01/12/2026";

export const DEFAULT_STORE_CONTACT = {
  name: "Cổ Phục Hoàng Thành",
  address: "Đại học FPT Đà Nẵng, Khu đô thị FPT City, Phường Hòa Hải, Quận Ngũ Hành Sơn, Thành phố Đà Nẵng",
  phone: "0236 730 0999",
  businessHours: "08:00 - 20:00",
};

/**
 * Tóm tắt nhanh các điều khoản hiển thị tại bước xác nhận đơn hàng & biên bản bàn giao.
 * Đồng bộ 100% với quy tắc nghiệp vụ đang chạy trong hệ thống.
 */
export const QUICK_RENTAL_TERMS: readonly string[] = [
  "Không tự ý giặt máy, không ủi nhiệt độ cao, không dùng chất tẩy rửa mạnh hoặc phơi trực tiếp dưới nắng gắt.",
  "Tránh để trang phục tiếp xúc nước hoa nồng độ cao, rượu bia, dầu mỡ, son phấn hoặc hoá chất làm ố/biến dạng vải.",
  "Không tự ý cắt sửa form dáng, may vá, bấm kim hoặc đính kèm phụ kiện sắc nhọn lên vải tơ tằm/gấm thêu.",
  "Kiểm tra đúng mẫu, size, phụ kiện khi bàn giao; với đơn giao tận nơi vui lòng quay video mở hộp và báo lỗi trong 30 phút để được đổi miễn phí ship hoặc hoàn tiền nếu lỗi từ shop.",
  "Trả đồ đúng hạn ngày kết thúc thuê (trước 20:00 tại showroom). Sau 00:00 ngày kế tiếp hệ thống tự chuyển Quá hạn và tính 10.000đ/ngày.",
  "Phí bồi thường hư hỏng/mất đồ tính theo Bảng định mức lỗi hoặc % giá trị sản phẩm. Nếu phạt vượt tiền cọc, khách hàng thanh toán phần chênh lệch.",
];

/**
 * Bảng định mức bồi thường mặc định (khớp `ADMIN_SETTING_DEFINITIONS["damage_fee_table"]` ở backend).
 */
export const DEFAULT_DAMAGE_FEE_POLICY_ROWS: readonly DamageFeePolicyRow[] = [
  {
    label: "Mất khuy / tuột chỉ",
    feeText: "30.000đ",
    severityLabel: "Nhẹ",
    note: "Mức phí cố định cho các lỗi khâu vá cơ bản.",
  },
  {
    label: "Rách nhỏ / sờn vải nhẹ",
    feeText: "50.000đ",
    severityLabel: "Nhẹ",
    note: "Lỗi bề mặt có thể phục hồi bằng xử lý thủ công.",
  },
  {
    label: "Vết bẩn không giặt sạch",
    feeText: "80.000đ",
    severityLabel: "Trung bình",
    note: "Cần tẩy điểm chuyên dụng cho vải tơ tằm/gấm.",
  },
  {
    label: "Rách to / mất phụ kiện đính",
    feeText: "20% giá trị (nấc 15% – 30%)",
    severityLabel: "Trung bình",
    note: "Tính theo % giá trị định giá sản phẩm, làm tròn tới 1.000đ.",
  },
  {
    label: "Biến dạng / ố vàng nghiêm trọng",
    feeText: "40% giá trị (nấc 30% – 60%)",
    severityLabel: "Cao",
    note: "Tổn hại nặng kết cấu vải; chuyển Quản lý thẩm định nếu vượt ngưỡng.",
  },
  {
    label: "Hư hỏng không phục hồi / mất đồ",
    feeText: "100% giá trị sản phẩm",
    severityLabel: "Nghiêm trọng",
    note: "Bồi thường tối đa 100% giá trị định giá; phụ kiện mất đền 100% giá vốn.",
  },
];

/**
 * Toàn văn Hợp Đồng & Chính Sách Thuê Cổ Phục (10 điều).
 */
export const RENTAL_CONTRACT_SECTIONS: readonly PolicyClause[] = [
  {
    id: "dieu-1",
    number: "Điều 1",
    title: "Đối tượng cho thuê & Thời hạn thuê",
    summary: "Quy định về phạm vi sản phẩm cho thuê, cách tính ngày thuê và gia hạn hợp đồng.",
    items: [
      "Bên A (Cửa hàng Cổ Phục Hoàng Thành) đồng ý cho Bên B (Khách hàng) thuê trang phục cổ phục, áo dài và phụ kiện đi kèm theo đúng mã mẫu, size và thời gian ghi nhận trên đơn thuê.",
      "Thời hạn thuê được tính theo ngày lịch từ Ngày bắt đầu thuê đến hết Ngày kết thúc thuê (tối đa 30 ngày cho mỗi đơn thuê).",
      "Khi có nhu cầu thuê thêm, Bên B có thể gửi yêu cầu Gia hạn trực tuyến trên trang cá nhân trước khi đơn quá hạn (tối đa 7 ngày cho mỗi lần gia hạn, tổng thời gian thuê không quá 30 ngày). Yêu cầu gia hạn giữ lịch tạm trong 30 phút và chỉ có hiệu lực sau khi thanh toán thành công.",
    ],
  },
  {
    id: "dieu-2",
    number: "Điều 2",
    title: "Giá thuê, Thanh toán & Thời hạn giữ chỗ đơn hàng",
    summary: "Cơ chế tính giá theo ngày, phương thức thanh toán và thời gian tự động hủy đơn chưa thanh toán.",
    items: [
      "Giá thuê trang phục được tính theo từng ngày trong kỳ thuê (đã áp dụng biểu giá theo ngày/lễ/cuối tuần nếu có). Ưu đãi thành viên (Plus 5%, Premium 10%) và Voucher giảm giá được áp dụng tự động theo mức có lợi nhất cho Bên B trên tiền thuê trang phục (không cộng dồn nhiều ưu đãi).",
      "Bên B thanh toán 100% tổng giá trị đơn hàng gồm: Tiền thuê thực trả + Tiền cọc bảo đảm tài sản + Phí giao nhận tận nơi (nếu chọn giao hàng).",
      "Hình thức thanh toán: Tiền mặt tại cửa hàng (chỉ áp dụng khi nhận trực tiếp tại showroom) hoặc chuyển khoản QR qua cổng PayOS (bắt buộc đối với đơn giao tận nơi).",
      "Thời hạn giữ chỗ đơn chưa thanh toán: Đơn thanh toán QR được giữ chỗ trong vòng 30 phút kể từ lúc đặt; đơn nhận tại quầy chuyển trạng thái Chờ thanh toán có thời hạn 2 giờ. Quá thời hạn trên mà chưa ghi nhận thanh toán, hệ thống tự động hủy đơn để giải phóng lịch cho khách khác.",
    ],
  },
  {
    id: "dieu-3",
    number: "Điều 3",
    title: "Tiền cọc bảo đảm tài sản (Security Deposit)",
    summary: "Mức cọc theo từng trang phục/size và nguyên tắc bảo toàn 100% tiền cọc.",
    items: [
      "Tiền cọc được niêm yết cố định theo từng mẫu trang phục và từng size tại thời điểm đặt đơn nhằm bảo đảm an toàn tài sản cổ phục.",
      "Các chương trình Voucher hoặc ưu đãi hạng thành viên không khấu trừ vào tiền cọc; tiền cọc luôn được thu đủ 100% và hoàn trả đầy đủ nếu trang phục được hoàn trả nguyên vẹn, đúng hạn.",
      "Phụ kiện thuê kèm (trâm, quạt, mão, hài...) không thu tiền cọc riêng nhưng vẫn chịu trách nhiệm bồi thường nếu phát sinh hư hỏng hoặc mất mát khi kiểm tra trả đồ.",
    ],
  },
  {
    id: "dieu-4",
    number: "Điều 4",
    title: "Giao nhận, Kiểm tra hiện trạng & Bàn giao",
    summary: "Trách nhiệm đối chiếu hiện trạng trước khi sử dụng để làm căn cứ hoàn cọc.",
    items: [
      "Khi nhận đồ tại showroom (khung giờ hoạt động 08:00 – 20:00), nhân viên Bên A và Bên B cùng kiểm tra đúng mẫu, size, mã tài sản, đủ phụ kiện đi kèm và chụp ảnh lưu biên bản bàn giao.",
      "Đối với đơn giao tận nơi, Bên B có trách nhiệm kiểm tra sản phẩm ngay khi nhận và quay video quá trình mở hộp (unboxing). Mọi lỗi phát sinh từ trước phải được thông báo cho Bên A trong vòng 30 phút kể từ lúc nhận để được ghi nhận miễn trừ trách nhiệm.",
      "Trường hợp lỗi từ cửa hàng (giao sai mẫu, sai size, rách/bẩn, thiếu phụ kiện): Bên A hỗ trợ đổi sang mẫu/size tương đương miễn phí vận chuyển 2 chiều (nếu còn lịch trống) hoặc cho phép từ chối nhận và hủy đơn hoàn 100% tổng số tiền đã thanh toán (bao gồm cả phí vận chuyển).",
      "Trường hợp Bên B không ưng ý / đổi ý ngay lúc kiểm tra nhận hàng (sản phẩm nguyên vẹn, đúng mô tả, chưa qua sử dụng): Bên B có thể yêu cầu đổi sang mẫu/size khác còn lịch trống (Bên B chịu phí vận chuyển đổi và phần chênh lệch giá/cọc nếu có) hoặc từ chối nhận ngay tại thời điểm bàn giao để được hoàn 100% tiền thuê và tiền cọc (không hoàn phí vận chuyển giao đi). Sau khi đã xác nhận nhận hàng, quá 30 phút kể từ lúc nhận hoặc trang phục đã có dấu hiệu sử dụng, đơn hàng chuyển sang thời hạn thuê bình thường và không áp dụng hoàn hủy.",
      "Biên bản bàn giao đã xác nhận cùng hình ảnh hiện trạng là căn cứ pháp lý để đối chiếu khi thu hồi và kiểm tra trả đồ.",
    ],
  },
  {
    id: "dieu-5",
    number: "Điều 5",
    title: "Quy định Bảo quản & Sử dụng Trang phục",
    summary: "Các quy tắc bắt buộc nhằm bảo vệ chất liệu tơ tằm, gấm và chi tiết thêu đính thủ công.",
    items: [
      "Dịch vụ giặt hấp chuyên sâu đã bao gồm trong giá thuê: Bên B tuyệt đối KHÔNG tự ý giặt máy, ngâm chất tẩy, vắt xoắn, ủi nhiệt độ cao hoặc phơi trực tiếp dưới ánh nắng gắt.",
      "Tránh để trang phục tiếp xúc trực tiếp với nước hoa nồng độ cao, rượu bia, dầu mỡ, đồ ăn có màu, son phấn, mực viết hoặc hoá chất tẩy rửa.",
      "Không tự ý cắt, xén, lên gấu, may vá, bấm ghim hoặc cài các vật sắc nhọn gây xước, rách hoặc đứt chỉ thêu trên bề mặt vải.",
      "Bảo quản trang phục và đầy đủ phụ kiện trong túi/hộp của cửa hàng khi di chuyển hoặc sau khi sử dụng.",
    ],
  },
  {
    id: "dieu-6",
    number: "Điều 6",
    title: "Chính sách Hủy đơn & Xử lý Sự cố trước bàn giao",
    summary: "Quyền hủy đơn của khách hàng, phương án đổi mẫu khi có sự cố và nguyên tắc hoàn tiền.",
    items: [
      "Bên B được quyền tự hủy đơn trên hệ thống khi đơn đang ở một trong các trạng thái: Nháp, Chờ xác nhận, Đã xác nhận, hoặc Chờ thanh toán (trước khi đơn chuyển sang Đã thanh toán / Đang chuẩn bị).",
      "Nếu trước giờ bàn giao phát sinh sự cố khách quan với tài sản đã đặt (hư hỏng, bảo trì đột xuất, thất lạc), Bên A sẽ chủ động thay thế chiếc khác cùng mẫu/size hoặc đề xuất đổi sang mẫu tương đương / bỏ món bị sự cố.",
      "Khi đơn được hủy hợp lệ (do khách tự hủy trước khi chuẩn bị hàng, cửa hàng từ chối, quá hạn giữ chỗ, hủy do sự cố không khắc phục được hoặc từ chối nhận khi giao sai/lỗi từ cửa hàng), nếu Bên B đã thanh toán tiền trước đó, hệ thống ghi nhận hoàn trả 100% tổng số tiền đã thực thu. Riêng trường hợp từ chối nhận đơn giao tận nơi do thay đổi nhu cầu cá nhân khi hàng đúng mô tả và nguyên vẹn, Bên A hoàn trả 100% tiền thuê cùng tiền cọc và không hoàn phí vận chuyển đã phát sinh.",
    ],
  },
  {
    id: "dieu-7",
    number: "Điều 7",
    title: "Quy định Trả đồ & Phí Trả Trễ (Overdue)",
    summary: "Thời hạn hoàn trả và mức phí phạt tự động theo ngày khi quá hạn.",
    items: [
      "Bên B có trách nhiệm hoàn trả đầy đủ trang phục và phụ kiện trước khi kết thúc ngày hẹn trả (khuyến nghị bàn giao tại showroom trong giờ mở cửa 08:00 – 20:00, hoặc bàn giao đúng lịch hẹn cho đơn vị vận chuyển đối với đơn giao tận nơi).",
      "Sau mốc 00:00 ngày kế tiếp kể từ ngày kết thúc thuê mà Bên B chưa hoàn trả đồ (và không có gia hạn hợp lệ), hệ thống tự động chuyển trạng thái đơn sang Quá hạn.",
      "Phí phạt trả trễ được tính cố định theo ngày là 10.000đ/ngày quá hạn (tính ngay từ ngày đầu tiên sau mốc 00:00) cho đến thời điểm Bên A xác nhận đã nhận lại đủ hiện vật. Khoản phí này được khấu trừ trực tiếp vào tiền cọc khi tất toán.",
    ],
  },
  {
    id: "dieu-8",
    number: "Điều 8",
    title: "Kiểm tra sau thuê & Biểu phí Bồi thường Hư hỏng / Mất mát",
    summary: "Quy trình đối chiếu trước-sau, bảng định mức phạt và cơ chế thẩm định cấp Quản lý.",
    items: [
      "Khi nhận lại trang phục và phụ kiện, nhân viên Bên A kiểm tra hiện trạng thực tế và đối chiếu với ảnh bàn giao ban đầu (kết hợp công cụ AI hỗ trợ phân tích sự khác biệt).",
      "Mức phạt hư hỏng trang phục được áp dụng theo Bảng định mức lỗi (xem bảng chi tiết bên dưới). Trong mọi trường hợp, tổng tiền phạt của một trang phục không vượt quá 100% giá trị định giá của trang phục đó (ưu tiên lấy theo giá nhập tài sản; nếu chưa có sẽ tham chiếu tiền cọc hoặc 4 lần đơn giá thuê ngày).",
      "Đối với phụ kiện đi kèm: lỗi hư hỏng được tính phí khắc phục theo mức độ thực tế; trường hợp làm mất phụ kiện sẽ bồi thường 100% giá vốn niêm yết của tài sản phụ kiện đó.",
      "Cơ chế kiểm soát minh bạch: Mọi biên bản có tổng phạt vượt quá 30% tiền cọc, từ 70% giá trị trang phục trở lên, hoặc có lỗi mức độ Nghiêm trọng đều tự động chuyển Quản lý xem xét và phê duyệt trước khi khấu trừ.",
      "Trường hợp tổng tiền phạt (hư hỏng/mất mát + phí trả trễ) vượt quá số tiền cọc đang giữ, tiền cọc sẽ bị khấu trừ 100% và Bên B có trách nhiệm thanh toán bổ sung phần chênh lệch còn thiếu.",
    ],
  },
  {
    id: "dieu-9",
    number: "Điều 9",
    title: "Hoàn cọc & Tất toán (Deposit Refund)",
    summary: "Công thức quyết toán tiền hoàn và phương thức giải ngân hoàn cọc.",
    items: [
      "Sau khi toàn bộ trang phục và phụ kiện trong đơn đã hoàn tất kiểm tra, số tiền hoàn cọc cuối cùng được tính theo công thức: Tiền hoàn = max(0, Tiền cọc đã nộp + Khoản điều chỉnh trả thừa do đổi mẫu/bỏ món (nếu có) − Tổng phí phạt).",
      "Phương thức hoàn tiền: Đơn thanh toán tiền mặt được hoàn bằng tiền mặt tại quầy; đơn thanh toán chuyển khoản QR (PayOS) được hoàn qua chuyển khoản ngân hàng vào tài khoản chính chủ do Bên B cung cấp.",
      "Quy trình đối soát: Nhân viên tiếp nhận/xác nhận thông tin tài khoản nhận hoàn, Quản lý kiểm duyệt biên bản, thực hiện chuyển khoản và đính kèm ảnh chứng từ (ủy nhiệm chi/bill) để Bên B đối chiếu trực tiếp trên trang cá nhân. Thời gian xử lý mục tiêu trong vòng 48 giờ làm việc sau khi hoàn tất kiểm tra.",
    ],
  },
  {
    id: "dieu-10",
    number: "Điều 10",
    title: "Điểm thưởng Thành viên & Cam kết chung",
    summary: "Quyền lợi tích điểm Loyalty và hiệu lực thỏa thuận thuê.",
    items: [
      "Khi đơn hàng hoàn tất tất toán, Bên B được tích điểm thưởng Loyalty tương ứng với tiền thuê thực trả để thăng hạng thành viên (Basic, Plus, Premium) và đổi voucher ưu đãi cho các lần thuê tiếp theo.",
      "Hai bên cam kết trung thực trong việc kiểm đếm, chụp ảnh hiện trạng bàn giao và tuân thủ các điều khoản nêu trên. Việc Bên B tích chọn đồng ý điều khoản khi đặt đơn và/hoặc ký xác nhận biên bản bàn giao cấu thành sự chấp thuận đầy đủ đối với Hợp đồng và Chính sách này.",
    ],
  },
];

