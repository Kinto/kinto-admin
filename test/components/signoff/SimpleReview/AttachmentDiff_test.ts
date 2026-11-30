import { fetchAttachmentTexts } from "@src/components/signoff/SimpleReview/AttachmentDiff";

function stubFetch(files: Record<string, string>, contentType = "text/plain") {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url in files
        ? new Response(files[url], { headers: { "Content-Type": contentType } })
        : new Response("Not found", { status: 404 })
    )
  );
}

describe("fetchAttachmentTexts", () => {
  it("fetches both versions as text", async () => {
    stubFetch({ "/old": "a\nb\n", "/new": "a\nc\n" });
    expect(await fetchAttachmentTexts("/old", "/new")).toStrictEqual({
      oldText: "a\nb\n",
      newText: "a\nc\n",
    });
  });

  it.each(["application/json", "application/geo+json"])(
    "pretty-prints JSON served as %s",
    async contentType => {
      stubFetch({ "/old": '{"a":1}', "/new": '{"a":2}' }, contentType);
      expect(await fetchAttachmentTexts("/old", "/new")).toStrictEqual({
        oldText: '{\n  "a": 1\n}',
        newText: '{\n  "a": 2\n}',
      });
    }
  );

  it("leaves JSON as-is when it isn't served as JSON", async () => {
    stubFetch({ "/old": '{"a":1}', "/new": '{"a":2}' });
    expect(await fetchAttachmentTexts("/old", "/new")).toStrictEqual({
      oldText: '{"a":1}',
      newText: '{"a":2}',
    });
  });

  it("leaves invalid JSON as-is", async () => {
    stubFetch({ "/old": '{"a":1}', "/new": "{oops" }, "application/json");
    expect(await fetchAttachmentTexts("/old", "/new")).toStrictEqual({
      oldText: '{\n  "a": 1\n}',
      newText: "{oops",
    });
  });

  it("throws when a version can't be fetched", async () => {
    stubFetch({ "/old": "a" });
    await expect(fetchAttachmentTexts("/old", "/new")).rejects.toThrow(
      "HTTP 404 for /new"
    );
  });
});
