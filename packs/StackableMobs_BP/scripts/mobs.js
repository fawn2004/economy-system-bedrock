import { EntityDamageCause, system, world } from "@minecraft/server";
import { CONFIG as C, WILD_ANIMALS, WILD_HOSTILES } from "./config.js";
import { dist2, mobName, safely, typeOf } from "./util.js";

// A stack is one mob with these dynamic properties:
//   stk:count   how many mobs it stands for
//   stk:home    the spawner it came from (spawner mobs only)
//   stk:anchor  where a frozen spawner mob stands
//   stk:loose   set while water is carrying a spawner mob, until it lands
//   stk:chain   set while a stack that died from a fall is dying one by one
const SPAWNER_TAG = "stk_spawner_mob";
const ANIMALS = new Set(WILD_ANIMALS.map(typeOf));
const HOSTILES = new Set(WILD_HOSTILES.map(typeOf));
const isWildType = (id) => ANIMALS.has(id) || HOSTILES.has(id);

// Slimes and magma cubes come out of spawners at the size that drops loot,
// and the pieces a dead one splits into are removed.
const SIZE_EVENT = { "minecraft:slime": "spawn_small", "minecraft:magma_cube": "spawn_medium" };
const recentSplits = [];
const FLYING = new Set(["minecraft:blaze", "minecraft:ghast"]);
const WATER = new Set(["minecraft:water", "minecraft:flowing_water"]);

const homeOf = (e) => e.getDynamicProperty("stk:home");
const countOf = (e) => Number(e.getDynamicProperty("stk:count") ?? 1);
const mobOf = (e) => e.typeId.replace("minecraft:", "");
const labelFor = (e, n) => (n > 1 ? `§e${mobName(mobOf(e))} §fx${n}` : "");

function setCount(e, n) {
  e.setDynamicProperty("stk:count", n);
  e.nameTag = labelFor(e, n);
}

/** Things that must match to merge, and are put back on the next mob in the stack. */
function readLook(e) {
  return {
    color: safely(() => e.getComponent("minecraft:color")?.value),
    climate: safely(() => e.getProperty("minecraft:climate_variant")),
  };
}

function applyLook(e, look) {
  safely(() => {
    const c = e.getComponent("minecraft:color");
    if (c && look.color !== undefined) c.value = look.color;
  });
  safely(() => look.climate !== undefined && e.setProperty("minecraft:climate_variant", look.climate));
}

function spawnAdult(dim, type, loc) {
  const spawnEvent = SIZE_EVENT[type];
  const e = dim.spawnEntity(type, loc, spawnEvent ? { spawnEvent } : undefined);
  if (ANIMALS.has(type) && e.getComponent("minecraft:is_baby")) safely(() => e.triggerEvent("minecraft:ageable_grow_up"));
  return e;
}

// ---- spawner mobs ----------------------------------------------------------
function freeze(e) {
  if (!C.freezeSpawnerMobs) return;
  for (const [id, amplifier] of /** @type {[string, number][]} */ ([["slowness", 255], ["fire_resistance", 0]])) {
    if (!e.getEffect(id)) e.addEffect(id, 20000000, { amplifier, showParticles: false });
  }
  // Slowness doesn't stop swimming. Currents still push the mob.
  safely(() => e.getComponent("minecraft:underwater_movement")?.setCurrentValue(0));
}

function makeSpawnerMob(dim, type, anchor, home, count) {
  const e = spawnAdult(dim, type, anchor);
  e.setDynamicProperty("stk:home", home);
  e.setDynamicProperty("stk:anchor", anchor);
  e.addTag(SPAWNER_TAG);
  setCount(e, count);
  freeze(e);
  return e;
}

const isOpen = (b) => !!b && (b.isAir || WATER.has(b.typeId));

function findSpot(dim, d) {
  for (let i = 0; i < 8; i++) {
    const x = d.x + Math.floor(Math.random() * 5) - 2;
    const z = d.z + Math.floor(Math.random() * 5) - 2;
    for (const y of [d.y, d.y + 1, d.y - 1]) {
      const ok = safely(() => {
        const below = dim.getBlock({ x, y: y - 1, z });
        return isOpen(dim.getBlock({ x, y, z })) && isOpen(dim.getBlock({ x, y: y + 1, z })) && below && !isOpen(below);
      });
      if (ok) return { x: x + 0.5, y, z: z + 0.5 };
    }
  }
  return { x: d.x + 0.5, y: d.y + 1, z: d.z + 0.5 };
}

/** Adds mobs to the stack beside a spawner, or starts one. */
export function spawnFromSpawner(dim, home, d, amount) {
  const type = typeOf(d.mob);
  const near = dim
    .getEntities({ type, location: { x: d.x + 0.5, y: d.y + 0.5, z: d.z + 0.5 }, maxDistance: C.mergeRadius })
    .find((e) => homeOf(e) === home && !e.getDynamicProperty("stk:chain"));
  if (near) setCount(near, Math.min(C.maxMobStack, countOf(near) + amount));
  else makeSpawnerMob(dim, type, findSpot(dim, d), home, Math.min(C.maxMobStack, amount));
}

/** Keeps a spawner mob on its spot, unless water is carrying it or it is falling. */
function hold(e) {
  freeze(e);
  const l = e.location;
  const a = e.getDynamicProperty("stk:anchor");
  const settle = (loose) => {
    e.setDynamicProperty("stk:anchor", l);
    e.setDynamicProperty("stk:loose", loose || undefined);
  };
  if (!a || typeof a !== "object") return settle(false);
  const back = () => e.teleport(a, { rotation: e.getRotation() });
  const moved2 = (a.x - l.x) ** 2 + (a.z - l.z) ** 2;
  if (moved2 > 36) return back(); // too far for water: an enderman teleported
  if (e.isInWater) return settle(true);
  if (e.getDynamicProperty("stk:loose")) return settle(!e.isOnGround);
  if (l.y < a.y - 0.5 && !FLYING.has(e.typeId)) return settle(true); // the floor is gone
  if (moved2 > 0.25 || Math.abs(a.y - l.y) > 0.5) back();
}

function updateSpawnerMobs() {
  for (const id of new Set(world.getAllPlayers().map((p) => p.dimension.id))) {
    const groups = new Map();
    for (const e of world.getDimension(id).getEntities({ tags: [SPAWNER_TAG] })) {
      safely(() => {
        if (e.getDynamicProperty("stk:chain")) return;
        if (C.freezeSpawnerMobs) hold(e);
        if (e.nameTag !== labelFor(e, countOf(e))) return; // a player named it
        if (!groups.has(e.typeId)) groups.set(e.typeId, []);
        groups.get(e.typeId).push(e);
      });
    }
    // Stacks that water carries to the same place become one.
    for (const list of groups.values()) safely(() => mergeGroup(list, 1, 2, true));
  }
}

// ---- wild mobs -------------------------------------------------------------
function canMerge(e) {
  if (homeOf(e) || e.getDynamicProperty("stk:chain")) return false;
  if (e.nameTag !== labelFor(e, countOf(e))) return false; // name tag, or another add-on's mob
  if (e.getComponent("minecraft:is_baby") || e.getComponent("minecraft:is_tamed")) return false;
  if (e.getComponent("minecraft:leashable")?.isLeashed) return false;
  if (e.getComponent("minecraft:riding")) return false;
  return !e.getComponent("minecraft:rideable")?.getRiders().length;
}

/** keep = how many stacks to leave. overflow = merge into a full stack anyway and lose the extra. */
function mergeGroup(list, keep, radius = C.mergeRadius, overflow = false) {
  // Biggest first, so stacks grow instead of swapping mobs around.
  const mobs = list.map((e) => ({ e, n: countOf(e), at: e.location })).sort((a, b) => b.n - a.n);
  let left = mobs.length;
  const r2 = radius ** 2;
  for (let i = 0; i < mobs.length; i++) {
    const big = mobs[i];
    if (!big.n) continue;
    let total = big.n;
    for (let j = mobs.length - 1; j > i && left > keep; j--) {
      const small = mobs[j];
      if (!small.n || (!overflow && total + small.n > C.maxMobStack) || dist2(big.at, small.at) > r2) continue;
      small.e.remove();
      total = Math.min(C.maxMobStack, total + small.n);
      small.n = 0;
      left--;
    }
    if (total !== big.n) setCount(big.e, total);
  }
}

function mergeWildMobs() {
  const players = world.getAllPlayers();
  for (const id of new Set(players.map((p) => p.dimension.id))) {
    const here = players.filter((p) => p.dimension.id === id);
    const groups = new Map();
    const seen = new Set();
    for (const p of here) {
      for (const e of p.dimension.getEntities({ location: p.location, maxDistance: C.scanRadius })) {
        if (seen.has(e.id) || !isWildType(e.typeId)) continue;
        seen.add(e.id);
        if (!safely(() => canMerge(e), false)) continue;
        const key = e.typeId + JSON.stringify(readLook(e));
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(e);
      }
    }
    for (const list of groups.values()) {
      safely(() => mergeGroup(list, ANIMALS.has(list[0].typeId) ? 2 : 1));
    }

    // The label can stop a mob despawning by itself, so do it here.
    for (const type of HOSTILES) {
      for (const e of world.getDimension(id).getEntities({ type })) {
        safely(() => {
          if (homeOf(e) || countOf(e) < 2 || e.nameTag !== labelFor(e, countOf(e))) return;
          if (here.every((p) => dist2(p.location, e.location) > C.hostileDespawnRange ** 2)) e.remove();
        });
      }
    }
  }
}

// ---- deaths ----------------------------------------------------------------
function onDeath({ deadEntity: e, damageSource }) {
  const type = e.typeId;
  const home = homeOf(e);
  const count = countOf(e);
  const loc = e.location;
  const dim = e.dimension;
  const cause = damageSource.cause;

  if (home && SIZE_EVENT[type]) {
    recentSplits.push({ type, dim: dim.id, loc, tick: system.currentTick });
    if (recentSplits.length > 50) recentSplits.shift();
  }
  if (count < 2) return;

  const chain = e.getDynamicProperty("stk:chain") === true || cause === EntityDamageCause.fall;
  // /kill and the void take the whole stack
  if (!chain && (cause === EntityDamageCause.selfDestruct || cause === EntityDamageCause.void)) return;

  if (typeof home === "string") {
    const anchor = e.getDynamicProperty("stk:anchor");
    const moving = chain || e.getDynamicProperty("stk:loose") || !anchor || typeof anchor !== "object";
    const next = makeSpawnerMob(dim, type, moving ? loc : anchor, home, count - 1);
    if (moving) next.setDynamicProperty("stk:loose", true);
    if (chain) killNext(next);
    return;
  }
  const look = readLook(e);
  const next = spawnAdult(dim, type, loc);
  applyLook(next, look);
  setCount(next, count - 1);
  if (chain) killNext(next);
}

/** The whole stack fell, so the rest die too and each one drops its loot. */
function killNext(e) {
  e.setDynamicProperty("stk:chain", true);
  system.runTimeout(() => safely(() => e.kill()), 1);
}

export function registerMobs() {
  world.afterEvents.worldLoad.subscribe(() => {
    system.runInterval(updateSpawnerMobs, 10);
    if (C.stackWildMobs) system.runInterval(mergeWildMobs, 40);
  });

  world.afterEvents.entityDie.subscribe((ev) => safely(() => onDeath(ev)));

  world.afterEvents.entitySpawn.subscribe(({ entity }) => {
    safely(() => {
      if (!SIZE_EVENT[entity.typeId] || homeOf(entity)) return;
      const split = recentSplits.some(
        (r) => r.type === entity.typeId && r.dim === entity.dimension.id &&
          system.currentTick - r.tick <= 40 && dist2(r.loc, entity.location) <= 9
      );
      if (split) entity.remove();
    });
  });
}
