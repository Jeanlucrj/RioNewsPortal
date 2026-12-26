import {test} from "node:test";
import assert from "node:assert/strict";
import {due, candidates, topicOf, rioDay} from "./guide-calendar.js";
import {currentEntries} from "../../shared/guides.js";

test("Rio schedules use local dates, retry unfinished jobs only", () => {
  assert.equal(rioDay(new Date("2027-01-01T02:30:00Z")), "2026-12-31");
  const thu = "2027-04-08";
  assert.ok(due("baladas-rio", thu));
  assert.ok(!due("baladas-rio", thu, thu));
  assert.ok(!due("baladas-rio", "2027-04-09"));
  assert.ok(due("o-que-fazer-no-rio", "2027-04-05"));
  for (const key of ["eventos-culturais","shows-rio"] as const) assert.ok(due(key,thu));
  assert.ok(due("carnaval", "2027-02-06"));
  assert.ok(!due("carnaval", thu));
  assert.ok(due("reveillon", "2027-12-31"));
  assert.ok(!due("reveillon", thu));
  assert.equal(topicOf(["guia-rio","carnaval-2029"]), "carnaval");
});

test("cancellations, past dates, duplicates and off-topic events stay out", () => {
  const now = new Date("2027-01-01T12:00:00Z");
  const event = {title:"Concerto",slug:"concerto",category:{slug:"musica"},status:{code:"scheduled"},
    occurrences:[{startsAt:"2026-12-20T00:00:00Z",endsAt:"2026-12-21T00:00:00Z"},
      {startsAt:"2027-01-02T22:00:00Z",endsAt:"2027-01-03T01:00:00Z"}]};
  const pool = [event,event,{...event,slug:"cancelado",status:{code:"cancelled"}}];
  const entries = candidates("shows-rio",pool,now);
  assert.equal(entries.length,1);
  assert.equal(entries[0].start,event.occurrences[1].startsAt);
  assert.equal(candidates("eventos-culturais",pool,now).length,0);
  assert.equal(currentEntries({entries,checked:"2027-01-01"},Date.parse(entries[0].end)).length,0);
});
