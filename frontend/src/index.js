import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { BrandingProvider } from "./branding";
import { initPwa } from "./pwa";

initPwa();

const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(
  <React.StrictMode>
    <BrandingProvider>
      <App />
    </BrandingProvider>
  </React.StrictMode>
);
