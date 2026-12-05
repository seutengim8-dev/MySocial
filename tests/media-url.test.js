"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { parseCloudinaryUrl, publicIdFromAnyUrl, createMediaSigner } = require("../lib/media-url");

const authUrl = "https://res.cloudinary.com/demo/image/authenticated/s--abc--/v1/mysocial/photo.jpg";

test("cloudinary URL에서 전달 타입과 public_id를 뽑는다", () => {
  assert.deepEqual(parseCloudinaryUrl(authUrl, "demo"), {
    resourceType: "image",
    type: "authenticated",
    publicId: "mysocial/photo.jpg",
    isHeic: false,
  });
  const transformed = "https://res.cloudinary.com/demo/image/authenticated/s--abc--/t_f_jpg,q_auto/v12/mysocial/photo.heic";
  assert.equal(parseCloudinaryUrl(transformed, "demo").publicId, "mysocial/photo.heic");
  assert.equal(parseCloudinaryUrl(transformed, "demo").isHeic, true);
  assert.equal(parseCloudinaryUrl("https://res.cloudinary.com/demo/image/upload/v1/mysocial/a.jpg", "demo").type, "upload");
  assert.equal(parseCloudinaryUrl("https://res.cloudinary.com/other/image/upload/v1/mysocial/a.jpg", "demo"), null);
  assert.equal(parseCloudinaryUrl("https://evil.example/demo/image/upload/a.jpg", "demo"), null);
});

test("삭제할 public_id는 서명/변환 URL에서도 찾는다", () => {
  assert.equal(publicIdFromAnyUrl(authUrl), "mysocial/photo.jpg");
  assert.equal(
    publicIdFromAnyUrl("https://res.cloudinary.com/demo/image/authenticated/s--x--/t_f_jpg/v9/mysocial/a.heic"),
    "mysocial/a.heic"
  );
  assert.equal(publicIdFromAnyUrl("https://res.cloudinary.com/demo/image/upload/v1/other/a.jpg"), null);
});

test("authenticated 자산만 서명하고 중첩된 응답도 바꾼다", () => {
  const calls = [];
  const cloudinary = {
    url: (publicId, options) => {
      calls.push({ publicId, options });
      return `https://signed.example/${publicId}?type=${options.type}&sign=${options.sign_url}`;
    },
  };
  const signer = createMediaSigner({ cloudinary, cloudName: "demo" });

  const publicUrl = "https://res.cloudinary.com/demo/image/upload/v1/mysocial/old.jpg";
  assert.equal(signer.sign(publicUrl), publicUrl);

  const signed = signer.sign(authUrl);
  assert.equal(signed, "https://signed.example/mysocial/photo.jpg?type=authenticated&sign=true");
  assert.equal(calls[0].options.resource_type, "image");

  const deep = signer.signDeep({ messages: [{ file: { url: authUrl, name: "a.jpg" } }], ok: true });
  assert.equal(deep.messages[0].file.url, signed);
  assert.equal(deep.messages[0].file.name, "a.jpg");
  assert.equal(deep.ok, true);

  const when = new Date("2026-01-02T03:04:05.000Z");
  const kept = signer.signDeep({ at: when, list: [when] });
  assert.equal(kept.at, when);
  assert.equal(kept.list[0], when);
});
