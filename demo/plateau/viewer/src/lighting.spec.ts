import { describe, expect, it } from "vitest";
import { LIGHTINGS, lightPosition } from "./lighting";

describe("lightPosition", () => {
  it("turns an elevation above the horizon into a polar angle from straight above", () => {
    expect(lightPosition(140, 52)).toEqual([1.15, 140, 38]);
    expect(lightPosition(0, 90)).toEqual([1.15, 0, 0]);
    expect(lightPosition(270, 0)).toEqual([1.15, 270, 90]);
  });
});

describe("LIGHTINGS", () => {
  it("anchors each sun to the map where its azimuth and elevation say", () => {
    for (const l of Object.values(LIGHTINGS)) {
      expect(l.light.anchor).toBe("map");
      expect(l.light.position).toEqual(
        lightPosition(l.sunAzimuthDeg, l.sunElevationDeg),
      );
    }
  });

  it("casts shadows in both lightings", () => {
    expect(LIGHTINGS.day.light["shadow-intensity"]).toBeGreaterThan(0);
    expect(LIGHTINGS.sunset.light["shadow-intensity"]).toBeGreaterThan(0);
  });

  it("puts the sunset sun lower and in the west", () => {
    expect(LIGHTINGS.sunset.sunElevationDeg).toBeLessThan(
      LIGHTINGS.day.sunElevationDeg,
    );
    expect(LIGHTINGS.sunset.sunAzimuthDeg).toBeGreaterThan(180);
  });
});
