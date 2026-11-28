import type { Metadata } from "next";
import "./globals.css";
import { fontDisplay, fontSans } from "./fonts";
import { AuthProvider } from "@/components/auth/auth-provider";
import { CustomerChatProvider } from "@/components/chat/customer-chat-provider";
import { SmoothScrollProvider } from "@/components/common/smooth-scroll-provider";
import { FloatingHeritageCompanion } from "@/components/mascot";

export const metadata: Metadata = {
  title: "Cổ Phục Rental ERP",
  description: "Landing page và cổng đăng nhập cho hệ thống ERP thuê cổ phục, áo dài Việt Nam có thử đồ AI.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="vi" className={`${fontSans.variable} ${fontDisplay.variable}`}>
      <body className="text-ink font-sans" suppressHydrationWarning>
        <AuthProvider>
          <SmoothScrollProvider>
            <CustomerChatProvider>
              {children}
            </CustomerChatProvider>
            <FloatingHeritageCompanion />
          </SmoothScrollProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
