import "@fontsource/ibm-plex-sans-arabic/400.css";
import "@fontsource/ibm-plex-sans-arabic/500.css";
import "@fontsource/ibm-plex-sans-arabic/600.css";
import "@fontsource/cormorant-garamond/500.css";
import "@fontsource/cormorant-garamond/600.css";
import "@fontsource/cinzel/600.css";
import "@fontsource/cinzel/700.css";
import "@fontsource/amiri/400.css";
import "@fontsource/amiri/700.css";
import "./styles/main.css";
import { setLang, lang } from "./core/i18n";
import { GameController } from "./core/GameController";

setLang(lang());
const game = new GameController(document.getElementById("app")!);
game.boot().catch((e) => console.error(e));
