import type { Metadata } from 'next';
import './globals.css';
import { AppProvider } from '@/components/AppProvider';

export const metadata: Metadata = {
  title: 'Twiggy Genie — Your cravings. Your AI. Your order.',
  description: 'AI-powered food ordering platform powered by Model Context Protocol (MCP) with code-level dietary, allergen, and budget guardrails.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AppProvider>{children}</AppProvider>
      </body>
    </html>
  );
}
