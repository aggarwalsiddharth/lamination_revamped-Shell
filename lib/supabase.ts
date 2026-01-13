import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient } from "@supabase/supabase-js";
import "react-native-url-polyfill/auto"; // Must be at the top

// --- IMPORTANT ---
// 1. Get these values from your Supabase project's "API" settings.
// 2. DO NOT hardcode them here in a real app. Use Environment Variables.
//    For Expo, you can use a .env file and access with process.env.EXPO_PUBLIC_SUPABASE_URL
// 3. For this demo, we'll hardcode them so it's easier to get started.

const supabaseUrl = "https://hxclgbrlnpyaedxgrbeg.supabase.co";
const supabaseAnonKey =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh4Y2xnYnJsbnB5YWVkeGdyYmVnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NDIwNDY5NjIsImV4cCI6MjA1NzYyMjk2Mn0.yvyJRvfGBtgxNrrRgO-PIahUYxAoa51iFmXBTAWaIyo";

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: AsyncStorage as any,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});
