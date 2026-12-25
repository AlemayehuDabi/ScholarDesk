import type { DefaultOptions } from "@tanstack/react-query";

/** How the app asks for things. Every request is answered by the engine on this computer: losing the internet must
 *  never pause one (the default does), and an answer that says "no" is asked for again once; an engine that is still
 *  starting, three times. */
export const queryDefaults: DefaultOptions = {
  queries: { staleTime: 5_000, refetchOnWindowFocus: false, networkMode: "always", retry: (failures, error) => failures < (error instanceof TypeError ? 3 : 1) },
  mutations: { networkMode: "always" },
};
