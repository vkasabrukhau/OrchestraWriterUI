import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectSummary } from "@/shared/domain";

vi.mock("@/lib/api", () => ({ api: {}, API_MOCK: false, onAuthRequired: () => () => {}, errorMessage: (_e: unknown, f: string) => f }));
vi.mock("@/lib/audio", () => ({ peaksFromInfoMap: () => [] }));

import { useProject } from "@/lib/store/project";
import { NeedsScore } from "./NeedsScore";

const summary = (patch: Partial<ProjectSummary>) => ({ id: "p1", scoreName: "", status: "importing", ...patch }) as ProjectSummary;

beforeEach(() => {
  useProject.setState({ projectId: "p1", summary: null });
});

describe("NeedsScore", () => {
  it("with no score, asks for one on Import", () => {
    useProject.setState({ summary: summary({ scoreName: "" }) });
    render(<NeedsScore projectId="p1" title="Customize the display" />);
    expect(screen.getByText(/This project has no score yet/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Go to Import/ }).getAttribute("href")).toBe("/projects/p1/import");
  });

  it("when the score's parse failed, says it couldn't be read and why", () => {
    useProject.setState({ summary: summary({ scoreName: "big.musicxml", status: "failed", statusDetail: "70 parts exceed the 64-part limit." }) });
    render(<NeedsScore projectId="p1" title="Customize the display" />);
    expect(screen.getByRole("alert").textContent).toMatch(/This score couldn.t be read.*70 parts exceed the 64-part limit\./);
    expect(screen.queryByText(/This project has no score yet/)).toBeNull();
    expect(screen.getByRole("link", { name: /Go to Import/ })).toBeTruthy();
  });

  it("ignores another project's summary", () => {
    useProject.setState({ projectId: "p2", summary: summary({ id: "p2", scoreName: "x.musicxml", status: "failed", statusDetail: "bad" }) });
    render(<NeedsScore projectId="p1" title="Export" />);
    expect(screen.getByText(/This project has no score yet/)).toBeTruthy();
  });
});
