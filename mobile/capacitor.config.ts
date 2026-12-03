import type { CapacitorConfig } from "@capacitor/cli";

const serverUrl = process.env.WORKGRID_SERVER_URL || "https://mail.yourdomain.com";

const config: CapacitorConfig = {
  appId: "app.workgrid.mobile",
  appName: "WorkGrid",
  webDir: "www",
  server: {
    url: serverUrl,
    cleartext: serverUrl.startsWith("http://"),
  },
  plugins: {
    PushNotifications: {
      presentationOptions: ["badge", "sound", "alert"],
    },
  },
};

export default config;
