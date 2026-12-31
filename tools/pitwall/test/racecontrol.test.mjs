// Car references in race-control messages. Fixtures are synthetic: invented cars, codes and times.
import { test } from "node:test";
import assert from "node:assert/strict";
import { carRefs } from "../src/racecontrol.mjs";

const ENTRY = [{ number: 7, code: "AAA" }, { number: 8, code: "BBB" }, { number: 9, code: "CCC" }, { number: 10, code: "DDD" }, { number: 11, code: "EEE" }];

test("provider tag is official and listed first; the same car in the text is not repeated", () => {
  assert.deepEqual(carRefs("WAVED BLUE FLAG FOR CAR 11 (EEE) TIMED AT 12:00:00", 11, ENTRY), [{ driver: 11, source: "provider" }]);
});
test("cars named only in the text are marked as read from the message", () => {
  assert.deepEqual(carRefs("FIA STEWARDS: INCIDENT INVOLVING CARS 8 (BBB), 9 (CCC) AND 10 (DDD) WILL BE INVESTIGATED AFTER THE RACE", null, ENTRY).map((r) => [r.driver, r.source]), [[8, "message"], [9, "message"], [10, "message"]]);
});
test("a number without its code, or a code that does not match the entry list, is not linked", () => {
  assert.deepEqual(carRefs("PUSH CARS TO FRONT IN ORDER: 9", null, ENTRY), []);
  assert.deepEqual(carRefs("CAR 7 (BBB) TIME 1:30.000 DELETED", null, ENTRY), []);
  assert.deepEqual(carRefs("CAR 99 (XYZ) NOTED", null, ENTRY), []);
  assert.deepEqual(carRefs("GREEN LIGHT - PIT EXIT OPEN", null, ENTRY), []);
});
test("lap times and clock times in the text are not read as car numbers", () => {
  assert.deepEqual(carRefs("CAR 7 (AAA) TIME 1:30.000 DELETED - TRACK LIMITS AT TURN 3 LAP 5 12:00:00", null, ENTRY).map((r) => r.driver), [7]);
});
