import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Analytics } from "@vercel/analytics/react";
import { App } from "./App.tsx";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
    {/*
      Vercel Web Analytics: cookieless page-view counts for the deployed site.
      The mode is passed explicitly because the package detects development
      by reading process.env.NODE_ENV, which doesn't exist in a Vite app's
      browser code, so on its own it would assume production even locally.
      Vite's import.meta.env.DEV is reliable: local development never sends
      data.
    */}
    <Analytics mode={import.meta.env.DEV ? "development" : "production"} />
  </StrictMode>,
);
