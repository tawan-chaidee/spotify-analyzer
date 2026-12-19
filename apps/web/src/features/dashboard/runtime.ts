import type { SpotifyClient } from "../../api/spotify/client";
import type { DashboardController } from "./dashboard.svelte";

type DashboardPageComponent =
  typeof import("../../pages/dashboard/DashboardPage.svelte").default;

export type DashboardRuntime = {
  controller: DashboardController;
  client: SpotifyClient;
  Page: DashboardPageComponent;
};

type DashboardRuntimeOptions = {
  dataSource: "live" | "mock";
  getAccessToken: (forceRefresh?: boolean) => Promise<string>;
};

export function createDashboardRuntimeLoader({
  dataSource,
  getAccessToken,
}: DashboardRuntimeOptions): () => Promise<DashboardRuntime> {
  let runtimePromise: Promise<DashboardRuntime> | null = null;

  async function loadRuntime(): Promise<DashboardRuntime> {
    const [controllerModule, pageModule, client] = await Promise.all([
      import("./dashboard.svelte"),
      import("../../pages/dashboard/DashboardPage.svelte"),
      __DATA_SOURCE__ === "mock" && dataSource === "mock"
        ? import("../../mocks/spotify-client").then((m) =>
            m.createMockSpotifyClient(),
          )
        : import("../../api/spotify/client").then((m) =>
            m.createSpotifyClient({ getAccessToken }),
          ),
    ]);

    const controller = new controllerModule.DashboardController();

    return {
      controller,
      client,
      Page: pageModule.default,
    };
  }

  return () => {
    runtimePromise ??= loadRuntime().catch((error: unknown) => {
      runtimePromise = null;
      throw error;
    });
    return runtimePromise;
  };
}
