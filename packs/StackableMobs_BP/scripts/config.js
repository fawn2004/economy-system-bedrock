// Change these numbers, rebuild the pack, and re-import it.
export const CONFIG = {
  adminTag: "admin", // /tag <player> add admin: may break anyone's spawner

  // Mob stacking
  stackWildMobs: true, // merge naturally spawned mobs, not only spawner mobs
  mergeRadius: 8, // blocks
  maxMobStack: 1000,
  scanRadius: 48, // how far around each player wild mobs are merged
  hostileDespawnRange: 54, // wild hostile stacks further than this from every player are removed

  // Spawners
  maxSpawnerStack: 64, // spawners per block
  spawnSeconds: 10, // seconds between spawns
  mobsPerSpawn: 1, // per spawner in the stack
  activationRange: 16, // blocks from a player
  freezeSpawnerMobs: true, // spawner mobs stand still and don't burn
};

// Mobs that have a spawner. The id must have a structures/stk/spawner_<id>.mcstructure.
export const SPAWNERS = {
  pig: "Pig", chicken: "Chicken", sheep: "Sheep", rabbit: "Rabbit", cow: "Cow", mooshroom: "Mooshroom",
  zombie: "Zombie", husk: "Husk", drowned: "Drowned", skeleton: "Skeleton", stray: "Stray",
  wither_skeleton: "Wither Skeleton", spider: "Spider", cave_spider: "Cave Spider", creeper: "Creeper",
  slime: "Slime", magma_cube: "Magma Cube", witch: "Witch", enderman: "Enderman",
  zombie_pigman: "Zombified Piglin", blaze: "Blaze", guardian: "Guardian", ghast: "Ghast", iron_golem: "Iron Golem",
};

// Wild mobs that merge. Two stacks of each animal are kept so they can still be bred.
export const WILD_ANIMALS = ["cow", "pig", "sheep", "chicken"];
export const WILD_HOSTILES = [
  "zombie", "husk", "skeleton", "stray", "wither_skeleton", "spider", "cave_spider", "creeper", "witch",
  "enderman", "zombie_pigman", "blaze", "guardian",
];
