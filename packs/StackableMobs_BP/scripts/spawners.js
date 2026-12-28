import { ItemStack, system, world } from "@minecraft/server";
import { CONFIG as C, SPAWNERS } from "./config.js";
import { spawnFromSpawner } from "./mobs.js";
import { dist2, mobName, safely } from "./util.js";

// Each placed spawner is saved as the world dynamic property
//   stk:sp:<dimension>:<x>,<y>,<z> = { mob, stack, owner, ownerName }
// The block is a display-only spawner loaded from a structure: the mob spins
// inside, but this script does the spawning.
const BLOCK = "minecraft:mob_spawner";
const PREFIX = "stk:sp:";
const LORE = "§8stk:spawner:"; // last lore line of a spawner item, followed by the mob
const spawners = new Map();

const REPLACEABLE = new Set([
  "air", "short_grass", "tall_grass", "fern", "large_fern", "snow_layer", "water", "flowing_water", "lava",
  "flowing_lava", "deadbush", "vine", "short_dry_grass", "tall_dry_grass",
].map((id) => "minecraft:" + id));
const FACES = {
  Up: { x: 0, y: 1, z: 0 }, Down: { x: 0, y: -1, z: 0 }, North: { x: 0, y: 0, z: -1 },
  South: { x: 0, y: 0, z: 1 }, East: { x: 1, y: 0, z: 0 }, West: { x: -1, y: 0, z: 0 },
};

const keyOf = (dimId, l) => `${PREFIX}${dimId}:${l.x},${l.y},${l.z}`;
const isCreative = (p) => String(p.getGameMode()).toLowerCase() === "creative";
const canManage = (p, d) => d.owner === p.id || p.hasTag(C.adminTag);
const inventory = (p) => p.getComponent("minecraft:inventory")?.container;

function save(key, d) {
  spawners.set(key, d);
  world.setDynamicProperty(key, JSON.stringify({ mob: d.mob, stack: d.stack, owner: d.owner, ownerName: d.ownerName }));
}

function forget(key) {
  spawners.delete(key);
  world.setDynamicProperty(key, undefined);
}

function loadAll() {
  for (const key of world.getDynamicPropertyIds()) {
    if (!key.startsWith(PREFIX)) continue;
    const d = safely(() => JSON.parse(String(world.getDynamicProperty(key))));
    if (!d) continue;
    const cut = key.lastIndexOf(":");
    const [x, y, z] = key.slice(cut + 1).split(",").map(Number);
    spawners.set(key, { ...d, dim: key.slice(PREFIX.length, cut), x, y, z, timer: 0 });
  }
}

// ---- items -----------------------------------------------------------------
function makeItem(mob, amount) {
  const item = new ItemStack(BLOCK, amount);
  item.nameTag = `§r§d${mobName(mob)} Spawner`;
  item.setLore(["§7Tap a placed one to stack it", LORE + mob]);
  return item;
}

function mobFromItem(item) {
  if (item?.typeId !== BLOCK) return undefined;
  const mob = item.getLore().find((l) => l.startsWith(LORE))?.slice(LORE.length);
  return mob && SPAWNERS[mob] ? mob : undefined;
}

export function giveSpawners(player, mob, amount) {
  for (let left = amount; left > 0; left -= 64) {
    const extra = inventory(player)?.addItem(makeItem(mob, Math.min(64, left)));
    if (extra) player.dimension.spawnItem(extra, player.location);
  }
}

/** Takes up to max of this mob's spawners from the player's hand. Returns how many. */
function takeHeld(player, mob, max) {
  const inv = inventory(player);
  const slot = player.selectedSlotIndex;
  const held = inv?.getItem(slot);
  if (!held || mobFromItem(held) !== mob) return 0; // switched slots since the tap
  const n = Math.min(max, held.amount);
  if (isCreative(player)) return n;
  if (held.amount > n) {
    held.amount -= n;
    inv.setItem(slot, held);
  } else inv.setItem(slot, undefined);
  return n;
}

// ---- place, stack, break ---------------------------------------------------
function place(player, block, face, mob) {
  const target = REPLACEABLE.has(block.typeId) ? block : block.offset(FACES[face]);
  if (!target || !REPLACEABLE.has(target.typeId)) return;
  const loc = target.location;
  const p = player.location;
  const feet = Math.floor(p.y);
  if (loc.x === Math.floor(p.x) && loc.z === Math.floor(p.z) && (loc.y === feet || loc.y === feet + 1)) return;

  const dim = player.dimension;
  world.structureManager.place(`stk:spawner_${mob}`, dim, loc);
  if (!takeHeld(player, mob, 1)) {
    dim.getBlock(loc)?.setType("minecraft:air");
    return;
  }
  save(keyOf(dim.id, loc), {
    mob, stack: 1, owner: player.id, ownerName: player.name, dim: dim.id, x: loc.x, y: loc.y, z: loc.z, timer: 0,
  });
  player.playSound("dig.stone");
}

function addToStack(player, key, mob) {
  const d = spawners.get(key);
  if (!d) return;
  if (!canManage(player, d)) return player.sendMessage(`§cThis spawner belongs to ${d.ownerName}.`);
  const room = C.maxSpawnerStack - d.stack;
  if (room <= 0) return player.sendMessage(`§cThis spawner is full (x${C.maxSpawnerStack}).`);
  const n = takeHeld(player, mob, player.isSneaking ? room : 1);
  if (!n) return;
  d.stack += n;
  save(key, d);
  player.playSound("random.orb");
  showInfo(player, d);
}

function takeFromStack(player, key) {
  const d = spawners.get(key);
  if (!d) return;
  if (!canManage(player, d)) return player.sendMessage(`§cThis spawner belongs to ${d.ownerName}.`);
  const n = player.isSneaking ? d.stack : 1;
  if (n >= d.stack) {
    player.dimension.getBlock(d)?.setType("minecraft:air");
    forget(key);
  } else {
    d.stack -= n;
    save(key, d);
    showInfo(player, d);
  }
  giveSpawners(player, d.mob, n);
}

function showInfo(player, d) {
  player.onScreenDisplay.setActionBar(
    `§d${mobName(d.mob)} Spawner §fx${d.stack} §7| ${d.stack * C.mobsPerSpawn} every ${C.spawnSeconds}s | ${d.ownerName}`
  );
}

// ---- spawning --------------------------------------------------------------
function tick() {
  const players = world.getAllPlayers();
  for (const [key, d] of spawners) {
    if (!players.some((p) => p.dimension.id === d.dim && dist2(p.location, d) <= C.activationRange ** 2)) continue;
    safely(() => {
      const dim = world.getDimension(d.dim);
      const block = dim.getBlock(d);
      if (!block) return; // chunk not loaded
      if (block.typeId !== BLOCK) return forget(key); // removed by /fill or similar
      if (++d.timer < C.spawnSeconds) return;
      d.timer = 0;
      spawnFromSpawner(dim, key, d, d.stack * C.mobsPerSpawn);
    });
  }
}

export function registerSpawners() {
  world.afterEvents.worldLoad.subscribe(() => {
    loadAll();
    system.runInterval(tick, 20);
  });

  world.beforeEvents.playerInteractWithBlock.subscribe((ev) => {
    const { player, block, blockFace } = ev;
    const mob = mobFromItem(ev.itemStack);
    const key = keyOf(block.dimension.id, block.location);
    const d = spawners.get(key);
    if (d && !mob) {
      // Spawn eggs would turn the display block into a real spawner.
      if (ev.itemStack?.typeId.endsWith("_spawn_egg")) ev.cancel = true;
      if (ev.isFirstEvent) system.run(() => showInfo(player, d));
      return;
    }
    if (!mob) return;
    ev.cancel = true;
    if (!ev.isFirstEvent) return;
    system.run(() => (d?.mob === mob ? addToStack(player, key, mob) : place(player, block, blockFace, mob)));
  });

  world.beforeEvents.playerBreakBlock.subscribe((ev) => {
    const key = keyOf(ev.block.dimension.id, ev.block.location);
    if (!spawners.has(key)) return;
    ev.cancel = true;
    const player = ev.player;
    system.run(() => takeFromStack(player, key));
  });

  world.beforeEvents.explosion.subscribe((ev) => {
    ev.setImpactedBlocks(ev.getImpactedBlocks().filter((b) => !spawners.has(keyOf(b.dimension.id, b.location))));
  });
}
