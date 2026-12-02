<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use Illuminate\Http\Request;
use App\Models\Order;
use App\Models\CartSession;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use App\Models\Review;
use App\Models\OrderItem;

class OrderController extends Controller
{
    // 1. Lấy danh sách đơn hàng (kèm bộ lọc)
    public function index(Request $request)
    {
        // Eager load dùng quan hệ đúng: orderItems
        $query = Order::query()->with(['orderItems', 'user']);

        // Tìm kiếm chung (Mã, Tên, Phone, Email)
        if ($request->filled('search')) {
            $search = $request->search;
            $query->where(function ($q) use ($search) {
                $q->where('order_code', 'like', "%{$search}%")
                    ->orWhere('full_name', 'like', "%{$search}%")
                    ->orWhere('phone', 'like', "%{$search}%")
                    ->orWhere('email', 'like', "%{$search}%");
            });
        }

        // Lọc theo trạng thái
        if ($request->filled('status')) {
            $query->where('order_status', $request->status);
        }

        // Lọc theo phương thức thanh toán
        if ($request->filled('payment_method')) {
            $query->where('payment_method', $request->payment_method);
        }

        // Lọc theo ngày tạo
        if ($request->filled('date_from') && $request->filled('date_to')) {
            $query->whereBetween('created_at', [$request->date_from, $request->date_to]);
        }

        // Sắp xếp mặc định mới nhất
        $orders = $query->orderBy('created_at', 'desc')->paginate(10);

        return response()->json($orders);
    }

    // 2. Xem chi tiết đơn hàng
    public function show($order_code)
    {
        $order = Order::with([
            'orderItems',  
            'user',
            'couponUsages.coupon'
        ])
        ->where('order_code', $order_code)
        ->firstOrFail();

        return response()->json($order);
    }


    // 3. Cập nhật trạng thái đơn hàng
    public function updateStatus(Request $request, $order_code)
    {
        $request->validate([
            'order_status' => 'nullable|in:pending,confirmed,shipping,completed,cancelled',
            'payment_status' => 'nullable|in:pending,paid,failed'
        ]);

        // Eager load orderItems để duyệt qua các sản phẩm trong đơn
        $order = Order::with('orderItems')
            ->where('order_code', $order_code)
            ->firstOrFail();

        $oldStatus = $order->order_status;
        $newStatus = $request->order_status ?? $oldStatus;
        $newPaymentStatus = $request->payment_status ?? $order->payment_status;

        // Nếu không có gì thay đổi thì return luôn
        if ($oldStatus === $newStatus && $order->payment_status === $newPaymentStatus) {
            return response()->json(['message' => 'Dữ liệu không thay đổi']);
        }

        // Không cho phép thay đổi trạng thái của đơn đã hoàn thành.
        if ($oldStatus === 'completed' && $newStatus !== 'completed') {
            return response()->json([
                'message' => 'Không thể thay đổi trạng thái của đơn hàng đã hoàn thành.'
            ], 422);
        }

        // Cập nhật trạng thái mới
        $order->order_status = $newStatus;
        $order->payment_status = $newPaymentStatus;

        // --- RÀNG BUỘC LOGIC THỰC TẾ ---
        
        // 1. Nếu thanh toán Online (VNPay/Momo) mà FAILED -> Không cho phép giao hàng (Shipping)
        if ($order->payment_method !== 'cod' && $order->payment_status === 'failed' && $newStatus === 'shipping') {
            return response()->json(['message' => 'Không thể giao hàng khi thanh toán Online đang ở trạng thái Thất bại.'], 422);
        }

        // 2. Nếu thanh toán đang FAILED -> Không cho phép Hoàn thành (Completed)
        if ($order->payment_status === 'failed' && $newStatus === 'completed') {
            return response()->json(['message' => 'Không thể hoàn thành đơn hàng khi trạng thái thanh toán là Thất bại.'], 422);
        }

        // 3. CASE A: Đơn hàng vừa chuyển sang trạng thái Hoàn thành
        if ($newStatus === 'completed' && $oldStatus !== 'completed') {
            // Ép trạng thái thanh toán thành Đã thanh toán nếu chưa
            if ($order->payment_status !== 'paid') {
                $order->payment_status = 'paid';
            }
            
            // Gửi mail mời đánh giá
            if ($order->email) {
                Mail::send('review_request', ['order' => $order], function ($message) use ($order) {
                    $message->to($order->email);
                    $message->subject('Mời đánh giá đơn hàng #' . $order->order_code);
                });
            }
        }

        // CASE B: Hủy đơn (Cancelled) -> Hoàn lại kho (Restock)
        // Chỉ thực hiện khi đơn cũ KHÔNG PHẢI là cancelled (tránh cộng dồn nhiều lần)
        if ($newStatus == 'cancelled' && $oldStatus != 'cancelled') {
            foreach ($order->orderItems as $item) {
                $this->updateStock($item, 'increment');
            }
        }

        // CASE C: Khôi phục đơn hủy (Undo Cancel) -> Trừ lại kho
        // Chỉ thực hiện khi đơn cũ LÀ cancelled và chuyển sang trạng thái khác
        if ($oldStatus == 'cancelled' && $newStatus != 'cancelled') {
            foreach ($order->orderItems as $item) {
                $this->updateStock($item, 'decrement');
            }
        }

        $order->save();

        return response()->json([
            'message' => 'Cập nhật thành công',
            'order_status' => $order->order_status,
            'payment_status' => $order->payment_status
        ]);
    }


    private function updateStock($item, $action)
    {
        // Chỉ xử lý nếu có product_id (tránh trường hợp sản phẩm đã bị xóa cứng khỏi DB)
        if ($item->product_id) {
            // Tìm biến thể dựa trên: Product ID + Size + Color
            // Lưu ý: OrderItem lưu 'color', ProductVariant lưu 'color_name'.
            // Cần đảm bảo dữ liệu 2 bên khớp nhau.
            $variant = \App\Models\ProductVariant::where('product_id', $item->product_id)
                ->where('size', $item->size)
                ->where('color_name', $item->color) // Hoặc color_code tùy logic lưu của bạn
                ->first();

            if ($variant) {
                if ($action === 'increment') {
                    $variant->increment('quantity', $item->quantity);
                } else {
                    $variant->decrement('quantity', $item->quantity);
                }
            } else {
                // FALLBACK: Trường hợp sản phẩm không có biến thể (Simple Product)
                // Nếu logic của bạn cho phép sản phẩm không có variant, thì mới dùng đoạn này.
                // Nếu 100% sản phẩm đều có variant thì có thể bỏ qua.
                /*
                $product = \App\Models\Product::find($item->product_id);
                if ($product && in_array('quantity', $product->getFillable())) {
                     if ($action === 'increment') $product->increment('quantity', $item->quantity);
                     else $product->decrement('quantity', $item->quantity);
                }
                */
            }
        }
    }


    // 2. THÊM MỚI: Lấy thông tin để hiện lên trang Review (Đã bảo mật)
    public function getReviewInfo(Request $request, $order_code)
    {
        $user = $request->user('sanctum');
        
        $order = Order::with('orderItems')->where('order_code', $order_code)->first();

        if (!$order) {
            return response()->json(['message' => 'Không tìm thấy đơn hàng.'], 404);
        }

        // --- BẢO MẬT: Kiểm tra chủ sở hữu đơn hàng ---
        $email = $request->input('email');
        $phone = $request->input('phone');
        
        $isOwner = false;
        if ($user && $order->user_id === $user->id) $isOwner = true;
        if ($email && $order->email === $email) $isOwner = true;
        if ($phone && $order->phone === $phone) $isOwner = true;

        if (!$isOwner) {
            // Nếu khách chưa truyền email/phone (VD: Lần load trang đầu tiên của khách vãng lai) -> Báo 403 để frontend hiện Form
            if (!$email && !$phone) {
                return response()->json(['message' => 'Vui lòng cung cấp email hoặc số điện thoại để xác thực.'], 403);
            }
            // Nếu đã nhập nhưng sai thông tin
            return response()->json(['message' => 'Email hoặc Số điện thoại không khớp với đơn hàng.'], 403);
        }

        // 1. Chỉ cho phép review đơn đã hoàn thành
        if ($order->order_status !== 'completed') {
             return response()->json(['message' => 'Đơn chưa hoàn thành, chưa thể đánh giá.'], 400);
        }

        // 2. LOGIC KIỂM TRA ĐÃ REVIEW CHƯA
        $isReviewed = Review::where('order_id', $order->id)->exists();
        $order->is_reviewed = $isReviewed;

        return response()->json($order);
    }

    // 3. THÊM MỚI: Lưu đánh giá (Đã bảo mật)
    public function storeReviews(Request $request)
    {
        $request->validate([
            'order_code' => 'required|exists:orders,order_code',
            'reviews' => 'required|array',
            'reviews.*.rating' => 'required|integer|min:1|max:5',
            'email' => 'nullable|email',
            'phone' => 'nullable|string', 
        ]);

        $user = $request->user('sanctum');
        $order = Order::where('order_code', $request->order_code)->first();

        if (!$order) {
            return response()->json(['message' => 'Không tìm thấy đơn hàng.'], 404);
        }

        // --- BẢO MẬT: Kiểm tra chủ sở hữu đơn hàng ---
        $email = $request->input('email');
        $phone = $request->input('phone');
        
        $isOwner = false;
        if ($user && $order->user_id === $user->id) $isOwner = true;
        if ($email && $order->email === $email) $isOwner = true;
        if ($phone && $order->phone === $phone) $isOwner = true;

        if (!$isOwner) {
            if (!$email && !$phone) {
                return response()->json(['message' => 'Vui lòng cung cấp email hoặc số điện thoại để xác nhận.'], 403);
            }
            return response()->json(['message' => 'Email hoặc Số điện thoại không khớp với đơn hàng.'], 403);
        }
        
        if ($order->order_status !== 'completed') {
             return response()->json(['message' => 'Đơn chưa hoàn thành, chưa thể đánh giá.'], 400);
        }

        // Check xem đã đánh giá chưa (tránh spam)
        if (Review::where('order_id', $order->id)->exists()) {
            return response()->json(['message' => 'Đơn này đã đánh giá rồi'], 403);
        }

        foreach ($request->reviews as $item) {
            $valid = OrderItem::where('order_id', $order->id)
                              ->where('product_id', $item['product_id'])->exists();
            
            if ($valid) {
                Review::create([
                    'product_id' => $item['product_id'],
                    'user_id' => $order->user_id, // Lấy từ order
                    'order_id' => $order->id,
                    'rating' => $item['rating'],
                    'comment' => $item['comment'] ?? '',
                    'status' => 'approved'
                ]);
            }
        }

        return response()->json(['message' => 'Đánh giá thành công']);
    }

    // 4. Lấy danh sách giỏ hàng bị bỏ quên
    public function abandonedCarts()
    {
        $carts = CartSession::with(['product', 'user'])
            ->select(
                'session_id',
                'user_id',
                DB::raw('SUM(quantity * (SELECT price FROM products WHERE products.id = cart_sessions.product_id)) as total_value'),
                DB::raw('COUNT(*) as item_count'),
                DB::raw('MAX(updated_at) as last_activity')
            )
            ->groupBy('session_id', 'user_id')
            ->orderBy('last_activity', 'desc')
            ->paginate(10);

        return response()->json($carts);
    }

    // 5. Lấy chi tiết một giỏ hàng bị bỏ quên
    public function abandonedCartDetail($sessionId)
    {
        $items = CartSession::with('product')->where('session_id', $sessionId)->get();
        return response()->json($items);
    }
    public function getUniquePaymentMethods()
    {
        $methods = Order::select('payment_method')
            ->distinct()
            ->whereNotNull('payment_method')
            ->pluck('payment_method');
            
        return response()->json($methods);
    }
}
