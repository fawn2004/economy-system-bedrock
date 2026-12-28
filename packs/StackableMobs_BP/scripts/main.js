import { Player, system } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { SPAWNERS } from "./config.js";
import { registerMobs } from "./mobs.js";
import { giveSpawners, registerSpawners } from "./spawners.js";

registerMobs();
registerSpawners();

async function giveMenu(player) {
  const mobs = Object.keys(SPAWNERS);
  const form = new ActionFormData().title("Get a spawner");
  for (const mob of mobs) form.button(SPAWNERS[mob]);
  const { selection } = await form.show(player);
  if (selection !== undefined) giveSpawners(player, mobs[selection], 1);
}

// /scriptevent stk:menu                    pick a spawner from a list
// /scriptevent stk:give <mob> [amount]     e.g. /scriptevent stk:give zombie 16
system.afterEvents.scriptEventReceive.subscribe(
  ({ id, message, sourceEntity }) => {
    if (!(sourceEntity instanceof Player)) return;
    if (id === "stk:menu") giveMenu(sourceEntity);
    if (id !== "stk:give") return;
    const [mob, amount] = message.trim().split(/\s+/);
    if (!SPAWNERS[mob]) return sourceEntity.sendMessage("§cUse one of: " + Object.keys(SPAWNERS).join(", "));
    giveSpawners(sourceEntity, mob, Math.min(640, Math.max(1, Math.floor(Number(amount)) || 1)));
  },
  { namespaces: ["stk"] }
);
