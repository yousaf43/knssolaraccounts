import { describe, expect, it } from "vitest";
import { proposalCoverImage, proposalProjects } from "./proposalImagery";

describe("proposal cover subjects", () => {
  it("uses a flour mill for commercial proposals", () => {
    expect(proposalCoverImage("commercial").url).toBe(proposalProjects[0].photos[0]);
  });
  it("uses a home for domestic proposals", () => {
    expect(proposalCoverImage("domestic").url).toBe(proposalProjects[3].photos[0]);
  });
  it("uses an illustrative tubewell for agriculture, never a completed-project photo", () => {
    const cover = proposalCoverImage("agricultural");
    expect(cover.subject).toBe("Solar-powered agricultural tube-well");
    expect(cover.illustrative).toBe(true);
    expect(proposalProjects.flatMap(p => p.photos)).not.toContain(cover.url);
  });
  it("uses a flour mill for industrial proposals", () => {
    expect(proposalCoverImage("industrial").url).toBe(proposalProjects[0].photos[0]);
  });
});