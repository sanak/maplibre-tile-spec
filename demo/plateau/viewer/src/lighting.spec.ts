import { describe, expect, it } from "vitest";
import { LIGHTINGS, shadowCamera, sunDirection } from "./lighting";

describe("sunDirection", () => {
  it("points east for azimuth 90 at the horizon", () => {
    const [x, y, z] = sunDirection({ sunAzimuthDeg: 90, sunElevationDeg: 0 });
    expect(x).toBeCloseTo(1);
    expect(y).toBeCloseTo(0);
    expect(z).toBeCloseTo(0);
  });

  it("is a unit vector pointing up for the day sun", () => {
    const [x, y, z] = sunDirection(LIGHTINGS.day);
    expect(Math.hypot(x, y, z)).toBeCloseTo(1);
    expect(z).toBeGreaterThan(0);
    expect(x).toBeGreaterThan(0);
    expect(y).toBeLessThan(0);
  });
});

describe("LIGHTINGS", () => {
  it("sunset sun is lower and from the west", () => {
    expect(LIGHTINGS.sunset.sunElevationDeg).toBeLessThan(
      LIGHTINGS.day.sunElevationDeg,
    );
    expect(sunDirection(LIGHTINGS.sunset)[0]).toBeLessThan(0);
  });
});

describe("shadowCamera", () => {
  it("halves its width per zoom level", () => {
    expect(shadowCamera(15).halfWidth).toBe(1200);
    expect(shadowCamera(16).halfWidth).toBe(600);
    expect(shadowCamera(14).halfWidth).toBe(2400);
  });

  it("clamps its width", () => {
    expect(shadowCamera(20).halfWidth).toBe(150);
    expect(shadowCamera(8).halfWidth).toBe(6000);
  });

  it("depth holds a 400 m tower and the box diagonal", () => {
    for (let zoom = 11; zoom <= 20; zoom += 0.5) {
      const { halfWidth, distance, near, far } = shadowCamera(zoom);
      expect(far - near).toBeGreaterThanOrEqual(
        2 * Math.SQRT2 * halfWidth + 400,
      );
      expect(distance - near).toBeGreaterThanOrEqual(
        Math.SQRT2 * halfWidth + 400,
      );
    }
  });
});
