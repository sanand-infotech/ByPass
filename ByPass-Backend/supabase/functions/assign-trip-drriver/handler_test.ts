import { parseAssignTripInput } from "./handler.ts";

Deno.test("assignment request accepts positive integer IDs", () => {
  const input = parseAssignTripInput({ driverId: 7, tripId: 42 });
  if (input.driverId !== 7 || input.tripId !== 42) {
    throw new Error("Expected assignment IDs to be preserved");
  }
});

Deno.test("assignment request rejects invalid IDs", () => {
  for (
    const input of [
      { driverId: 0, tripId: 42 },
      { driverId: 7, tripId: -1 },
      { driverId: 7.5, tripId: 42 },
      { driverId: Number.MAX_SAFE_INTEGER + 1, tripId: 42 },
    ]
  ) {
    let rejected = false;
    try {
      parseAssignTripInput(input);
    } catch {
      rejected = true;
    }
    if (!rejected) {
      throw new Error("Expected invalid assignment IDs to be rejected");
    }
  }
});
