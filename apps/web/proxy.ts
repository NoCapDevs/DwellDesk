import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

/**
 * Keeps the staff session cookie fresh. Authorization is NOT decided here: area layouts
 * check the role on the server and Postgres RLS enforces data access.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (toSet) => {
          for (const { name, value } of toSet) request.cookies.set(name, value);
          response = NextResponse.next({ request });
          for (const { name, value, options } of toSet) response.cookies.set(name, value, options);
        },
      },
    },
  );

  // Refreshes the token if needed. Do not put code between client creation and this call.
  await supabase.auth.getUser();
  return response;
}

export const config = {
  // Staff areas only. Tenant links (/t/…) never carry a staff session.
  matcher: [
    '/',
    '/login',
    '/login/:path*',
    '/welcome',
    '/hello',
    '/setup',
    '/setup/:path*',
    '/r/:path*',
    '/j/:path*',
    '/me',
    '/w/:path*',
    '/owner/:path*',
    '/warden/:path*',
    '/founders',
  ],
};
