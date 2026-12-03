export function getAuthErrorMessage(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String(error.code).toLowerCase()
      : ''
  const message = error instanceof Error ? error.message.toLowerCase() : ''

  if (message.includes('.env.local') || message.includes('supabase')) {
    return 'Ứng dụng chưa được cấu hình Supabase. Hãy kiểm tra tệp .env.local.'
  }
  if (code.includes('invalid_credentials') || message.includes('invalid login credentials')) {
    return 'Email hoặc mật khẩu chưa chính xác.'
  }
  if (code.includes('email_not_confirmed') || message.includes('email not confirmed')) {
    return 'Bạn cần xác nhận email trước khi đăng nhập. Hãy kiểm tra hộp thư.'
  }
  if (code.includes('user_already_exists') || message.includes('user already registered')) {
    return 'Email này đã được đăng ký. Hãy đăng nhập hoặc dùng email khác.'
  }
  if (code.includes('weak_password') || message.includes('password should be')) {
    return 'Mật khẩu chưa đủ mạnh. Hãy dùng mật khẩu dài hơn.'
  }
  if (code.includes('email_address_invalid') || message.includes('invalid email')) {
    return 'Địa chỉ email chưa hợp lệ.'
  }
  if (code.includes('rate_limit') || message.includes('too many requests')) {
    return 'Bạn thử quá nhiều lần. Vui lòng chờ một chút rồi thử lại.'
  }
  if (message.includes('fetch') || message.includes('network')) {
    return 'Không thể kết nối máy chủ. Hãy kiểm tra mạng rồi thử lại.'
  }

  return 'Đã có lỗi xảy ra. Vui lòng thử lại sau.'
}
