import { createApp } from "vue";
import App from "./App.vue";
import "./style.css";
for (const type of ["gesturestart", "gesturechange", "gestureend"]) document.addEventListener(type, (e) => e.preventDefault(), { passive: false });

createApp(App).mount("#app");
