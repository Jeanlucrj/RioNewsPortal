import assert from "node:assert/strict";
import {
  buildWindyMapEmbedUrl,
  deduplicateWindyWebcams,
  normalizeWindyWebcam,
  WINDY_ATTRIBUTION,
} from "./windy-webcams.js";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`✓ ${name}`);
}

test("buildWindyMapEmbedUrl builds valid HTTPS Rio map URLs for all layers", () => {
  for (const overlay of ["rain", "wind", "temp", "waves"] as const) {
    const u = new URL(buildWindyMapEmbedUrl(overlay));
    assert.equal(u.protocol, "https:");
    assert.equal(u.hostname, "embed.windy.com");
    assert.equal(u.searchParams.get("overlay"), overlay);
    assert.equal(u.searchParams.get("lat"), "-22.907");
    assert.equal(u.searchParams.get("lon"), "-43.173");
  }
});

test("normalizeWindyWebcam rejects inactive and insecure URLs", () => {
  assert.equal(normalizeWindyWebcam({ webcamId: 123, status: "inactive", images: { current: { preview: "https://x/a.jpg" } } }, "rj"), null);
  assert.equal(normalizeWindyWebcam({ webcamId: 123, status: "active", images: { current: { preview: "http://insecure/a.jpg" } } }, "rj"), null);
  assert.equal(normalizeWindyWebcam({ webcamId: 0, status: "active", images: { current: { preview: "https://x/a.jpg" } } }, "rj"), null);
});

test("normalizeWindyWebcam formats active RJ and curated world cameras cleanly", () => {
  const rj = normalizeWindyWebcam(
    {
      webcamId: 1582395525,
      status: "active",
      title: "New Fribourg: Alto das Braunes",
      location: { city: "New Fribourg", region: "Rio de Janeiro", country: "Brazil", country_code: "BR" },
      images: { current: { preview: "https://imgproxy.windy.com/preview.jpg" } },
      urls: { detail: "https://windy.com/webcams/1582395525" },
      lastUpdatedOn: "2027-01-02T20:00:00Z",
    },
    "rj"
  );
  assert.ok(rj);
  assert.equal(rj.city, "Nova Friburgo");
  assert.equal(rj.title, "Nova Friburgo: Alto das Braunes");

  const ny = normalizeWindyWebcam(
    {
      webcamId: 1793920234,
      status: "active",
      title: "Weehawken",
      location: { city: "Weehawken", region: "New Jersey", country: "United States", country_code: "US" },
      images: { current: { preview: "https://imgproxy.windy.com/ny.jpg" } },
      urls: { detail: "https://windy.com/webcams/1793920234" },
    },
    "world"
  );
  assert.ok(ny);
  assert.equal(ny.title, "Nova York · Midtown");
  assert.equal(ny.city, "Nova York");
  assert.equal(WINDY_ATTRIBUTION.url, "https://www.windy.com/webcams");
});

test("deduplicateWindyWebcams keeps only the newest entry for duplicate Paraty camera", () => {
  const older = {
    id: 1731581642,
    title: "Paraty",
    city: "Paraty",
    region: "Rio de Janeiro",
    country: "Brazil",
    countryCode: "BR",
    previewUrl: "https://imgproxy.windy.com/a.jpg",
    detailUrl: "https://windy.com/webcams/1731581642",
    lastUpdatedOn: "2027-01-02T20:16:22.000Z",
  };
  const newer = {
    id: 1793876520,
    title: "Paraty",
    city: "Paraty",
    region: "Rio de Janeiro",
    country: "Brazil",
    countryCode: "BR",
    previewUrl: "https://imgproxy.windy.com/b.jpg",
    detailUrl: "https://windy.com/webcams/1793876520",
    lastUpdatedOn: "2027-01-02T20:16:30.000Z",
  };
  const friburgo = { ...newer, id: 1582395525, city: "Nova Friburgo", title: "Nova Friburgo: Alto das Braunes" };
  const result = deduplicateWindyWebcams([older, newer, friburgo]);
  assert.equal(result.length, 2);
  assert.equal(result.find((c) => c.city === "Paraty")?.id, 1793876520);
});

test("normalizeWindyWebcam formats curated São Paulo cams (São José dos Campos)", () => {
  const sjc = normalizeWindyWebcam(
    {
      webcamId: 1745713114,
      status: "active",
      title: "São José dos Campos › North-east",
      location: { city: "São José dos Campos", region: "São Paulo", country: "Brazil", country_code: "BR" },
      images: { current: { preview: "https://imgproxy.windy.com/sjc.jpg" } },
      urls: { detail: "https://windy.com/webcams/1745713114" },
    },
    "sp"
  );
  assert.ok(sjc);
  assert.equal(sjc.title, "São José dos Campos");
  assert.equal(sjc.city, "São José dos Campos");
});

console.log(`\nALL ${passed} WINDY WEBCAMS TESTS PASSED.`);
