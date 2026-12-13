// Tuning constants. Values marked (Unity) come from the original C# scripts.

export const FLIGHT = {
  boostMultiplier: 1.7, // (Unity) DragonFlightController.boostMultiplier
  acceleration: 22, // Unity: 12 — faster response feels better with mouse steering
  pitchRate: 65, // (Unity) deg/s
  yawRate: 55, // (Unity) deg/s
  rollAngle: 55, // (Unity) deg
  verticalLift: 10, // (Unity)
  mouseSensitivity: 0.0021, // rad per pixel (× settings.sensitivity)
  maxPitch: 1.25, // rad
  autoLevel: 0.7, // pitch return per second when no input
  diveSpeedBonus: 14, // extra speed when diving
  minSpeedFactor: 0.55,
};

export const ENERGY = {
  max: 100,
  regen: 24,
  regenDelay: 0.6,
  boostDrain: 22,
  fireCost: 7,
};

export const COMBAT = {
  fireInterval: 0.22,
  fireballSpeed: 150,
  fireballLife: 2.2,
  fireballBaseDamage: 20,
  aimAssistDeg: 7,
  hitInvuln: 0.45,
};

export const HUNTERS = {
  // (Unity) HunterDirector
  spawnRadius: 140, // Unity spawnRadius; we spawn a bit further (×1.5) so they approach visibly
  baseSpawnInterval: 24,
  minSpawnInterval: 5,
  maxHunters: 4,
  firstSpawn: 14,
  // (Unity) HunterChaser
  baseSpeed: 15,
  turnSpeed: 2,
  damageDistance: 7,
  gyro: { hp: 30, damage: 4.5, fireInterval: 2.6, range: 85, keepDist: 28, reward: 12 },
  airship: { hp: 110, damage: 11, fireInterval: 4.6, range: 150, keepDist: 85, reward: 40, speedMul: 0.55 },
};

export const ECONOMY = {
  foodReward: 15, // (Unity) FoodPickup.coinReward
  escapeReward: 50, // (Unity) EscapeZone.escapeReward
  goldenMultiplier: 5,
  caughtKeep: 0.5, // fraction of the bag kept when caught
  foodCount: 64,
  gateAfterFood: 8,
  gateAfterSeconds: 75,
  homeBiomeBonus: 1.25,
  healPerFood: 0.1,
  regenDelay: 5, // seconds without damage before slow healing starts
  regenRate: 0.02, // fraction of max HP per second
};

/** Rewards scale with dragon power so the 486-dragon ladder stays reachable. */
export function rewardScale(power) {
  return 1 + (power - 1) / 22;
}
