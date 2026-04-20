import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { MapsMVP } from "./pages/MapsMVP.js";
import { TokenGallery } from "./pages/TokenGallery.js";
import "./index.css";

const isGallery = window.location.hash === "#gallery";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {isGallery ? <TokenGallery /> : <MapsMVP />}
  </StrictMode>
);
