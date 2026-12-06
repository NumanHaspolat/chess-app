// Turkish dictionary (English text -> Turkish). Parts live in src/tr/.
import ui from "./tr/ui.js";
import help from "./tr/help.js";
import account from "./tr/account.js";
import game from "./tr/game.js";
import extras from "./tr/extras.js";
import online from "./tr/online.js";

export default { ...ui, ...help, ...account, ...game, ...extras, ...online };
