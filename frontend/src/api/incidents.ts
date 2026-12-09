import { api } from "./client";
import type { IncidentSearchResponse, ApiParams } from "./types";

export async function searchIncidents(params: ApiParams): Promise<IncidentSearchResponse> {
  const { data } = await api.get<IncidentSearchResponse>("/knowledge-base/search/", { params });
  return data;
}
