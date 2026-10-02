import { describe, expect, it } from "vitest";
import { measureLine, pointAt, projectOntoLine } from "./geo";

// North for ~111 km, then east for ~70 km.
const line = measureLine([
	[0, 51],
	[0, 52],
	[1, 52],
]);
const northKm = line.cumKm[1];

describe("pointAt", () => {
	it("returns the start for km <= 0 and the end for km past the route", () => {
		expect(pointAt(line, 0)).toEqual([0, 51]);
		expect(pointAt(line, -5)).toEqual([0, 51]);
		expect(pointAt(line, 9999)).toEqual([1, 52]);
	});

	it("interpolates inside the first segment", () => {
		const [lng, lat] = pointAt(line, northKm / 2);
		expect(lng).toBeCloseTo(0);
		expect(lat).toBeCloseTo(51.5);
	});

	it("finds the right segment past a corner", () => {
		const total = line.cumKm[2];
		const [lng, lat] = pointAt(line, northKm + (total - northKm) / 2);
		expect(lng).toBeCloseTo(0.5);
		expect(lat).toBeCloseTo(52);
	});

	it("is the inverse of projectOntoLine for points on the route", () => {
		const p = pointAt(line, 40);
		expect(projectOntoLine(line, p).kmAlong).toBeCloseTo(40, 1);
	});
});
