import Play from "./play/Play";
import { loadModels } from "./play/models";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";

const play = location.hash === "#play";

// the game needs its models before the first frame
(play ? loadModels() : Promise.resolve()).then(() => {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      {play ? <Play /> : <App />}
    </StrictMode>
  );
});
