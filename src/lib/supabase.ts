const supabaseUrl =
  import.meta.env.VITE_SUPABASE_URL ||
  import.meta.env.NEXT_PUBLIC_SUPABASE_URL;

if (!supabaseUrl) {
  throw new Error("缺少 Supabase 配置，请设置 VITE_SUPABASE_URL");
}

export const functionsUrl = (
  import.meta.env.VITE_SUPABASE_FUNCTIONS_URL ||
  `${supabaseUrl}/functions/v1`
).replace(/\/$/, "");
