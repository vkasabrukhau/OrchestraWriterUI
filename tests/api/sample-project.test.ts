import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ProjectDto, RegisterScoreResponse } from "@/shared/api";
import type { ProjectSummary } from "@/shared/domain";
import { env } from "@/server/config/env";
import { ensureSampleProject, SAMPLE_TITLE } from "@/server/services/sample-project";
import { Client, setupDatabase, signUp, teardown, waitForJob } from "./helpers";

/** Every user's library starts with the Tchaikovsky 6 · Hallé sample, once (services/sample-project.ts). */

/** The API tests run with SAMPLE_PROJECT=off (vitest.api.config.mts); flip the switch for one test. */
async function withSample<T>(on: boolean, run: () => Promise<T>): Promise<T> {
  const flags = env as { sampleProject: boolean };
  const before = flags.sampleProject;
  flags.sampleProject = on;
  try {
    return await run();
  } finally {
    flags.sampleProject = before;
  }
}

beforeAll(setupDatabase);
afterAll(teardown);

describe("sample project", () => {
  it("is created once, ready and synced, and stays deleted", async () => {
    const { client, userId } = await signUp();
    const id = Number(userId);

    // two library loads at once still make one sample
    await Promise.all([ensureSampleProject(id), ensureSampleProject(id)]);
    await ensureSampleProject(id);
    const list = (await client.get<{ projects: ProjectSummary[] }>("/api/projects")).body.projects;
    const samples = list.filter((p) => p.title === SAMPLE_TITLE);
    expect(samples).toHaveLength(1);
    const summary = samples[0];
    expect(summary.parts).toBe(17);
    expect(summary.measures).toBe(354);
    expect(summary.status).toBe("ready");
    expect(summary.hasRecording).toBe(true);
    expect(summary.stage).toBe("sync");

    const project = (await client.get<{ project: ProjectDto }>(`/api/projects/${summary.id}`)).body.project;
    expect(project.sync?.auto).toHaveLength(354);
    expect(project.sync?.manual).toEqual([]);
    expect(project.audioPeaks).toHaveLength(420);

    expect((await client.delete(`/api/projects/${summary.id}`)).status).toBe(204);
    await ensureSampleProject(id);
    const after = (await client.get<{ projects: ProjectSummary[] }>("/api/projects")).body.projects;
    expect(after.filter((p) => p.title === SAMPLE_TITLE)).toHaveLength(0);
  }, 60_000);

  it("fills a project with the sample score and recording from the Import page", async () => {
    const { client } = await signUp();
    const created = await client.post<{ project: ProjectDto }>("/api/projects", {});
    const id = created.body.project.id;
    const res = await withSample(true, () => client.post<RegisterScoreResponse>(`/api/projects/${id}/sample-files`, {}));
    expect(res.status).toBe(202);
    const job = await waitForJob(client, res.body.job.id);
    expect(job.status).toBe("succeeded");
    const project = (await client.get<{ project: ProjectDto }>(`/api/projects/${id}`)).body.project;
    expect(project.measures).toBe(354);
    expect(project.parts).toBe(17);
    expect(project.hasRecording).toBe(true);
    expect(project.audioPeaks).toHaveLength(420);
    expect(project.sync).toBeNull();

    // another user's project is not found
    const other = await signUp();
    expect((await withSample(true, () => other.client.post(`/api/projects/${id}/sample-files`, {}))).status).toBe(404);
  }, 60_000);

  it("is switched off as a whole by SAMPLE_PROJECT=off: no route, and the config says so", async () => {
    const { client } = await signUp();
    const id = (await client.post<{ project: ProjectDto }>("/api/projects", {})).body.project.id;

    await withSample(false, async () => {
      expect((await new Client().get<{ sampleEnabled: boolean }>("/api/config")).body.sampleEnabled).toBe(false);
      const res = await client.post<{ code: string }>(`/api/projects/${id}/sample-files`, {});
      expect(res.status).toBe(404);
      expect(res.body.code).toBe("not_found");
    });
    // nothing was copied into the project
    const project = (await client.get<{ project: ProjectDto }>(`/api/projects/${id}`)).body.project;
    expect(project.hasRecording).toBe(false);
    expect(project.parts).toBe(0);

    await withSample(true, async () => {
      expect((await new Client().get<{ sampleEnabled: boolean }>("/api/config")).body.sampleEnabled).toBe(true);
    });
  });
});
