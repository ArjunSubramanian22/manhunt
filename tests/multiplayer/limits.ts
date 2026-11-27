/**
 * Figures checked against Supabase docs on 2026-11-27.
 * Sources are listed in docs/TEST_PLAN.md. The report embeds this briefing
 * so a PASS run still shows tomorrow's same-network constraint.
 */
export interface SupabaseLimitBriefing {
  checkedOn: string;
  anonymousSignInsPerIpPerHour: number;
  anonymousBurstEqualsConfiguredLimit: boolean;
  signInSignUpPer5MinPerIpExcludingAnonymous: number;
  tokenEndpointPer5MinPerIp: number;
  tokenEndpointBurst: number;
  builtInEmailsPerHour: number;
  realtimeConcurrentConnections: number;
  realtimeMessagesPerSecond: number;
  realtimeChannelJoinsPerSecond: number;
  realtimeMessagesPerMonth: number;
  presenceMessagesPerSecond: number;
  presenceCallsPerClientPer30Seconds: number;
  databaseMaxConnectionsNano: number;
  poolerMaxClientsNano: number;
  poolerDefaultPoolSizeNano: number;
  databaseSizeMb: number;
  egressGb: number;
  monthlyActiveUsersIncluded: number;
  freeProjectPauseAfterDays: number;
  activeProjectLimit: number;
  summary: string;
}

export const supabaseLimits: SupabaseLimitBriefing = {
  checkedOn: "2026-11-27",
  anonymousSignInsPerIpPerHour: 30,
  anonymousBurstEqualsConfiguredLimit: true,
  signInSignUpPer5MinPerIpExcludingAnonymous: 30,
  tokenEndpointPer5MinPerIp: 150,
  tokenEndpointBurst: 30,
  builtInEmailsPerHour: 2,
  realtimeConcurrentConnections: 200,
  realtimeMessagesPerSecond: 100,
  realtimeChannelJoinsPerSecond: 100,
  realtimeMessagesPerMonth: 2_000_000,
  presenceMessagesPerSecond: 20,
  presenceCallsPerClientPer30Seconds: 5,
  databaseMaxConnectionsNano: 60,
  poolerMaxClientsNano: 200,
  poolerDefaultPoolSizeNano: 15,
  databaseSizeMb: 500,
  egressGb: 5,
  monthlyActiveUsersIncluded: 50_000,
  freeProjectPauseAfterDays: 7,
  activeProjectLimit: 2,
  summary: [
    "Thirty players on one venue Wi-Fi share one public IP.",
    "Anonymous sign-in allows 30 requests per hour from that IP, and the burst size is also 30.",
    "The 30th new anonymous user is the last one that hour. A dress rehearsal, a retry, or a reconnect that calls anonymous sign-in again returns 429.",
    "The bucket refills at about one token every two minutes, so a rehearsal 30 minutes beforehand leaves only about 15 sign-ins.",
    "Raise rate_limit_anonymous_users (dashboard Authentication > Rate Limits) to at least 200 before anyone tests from the venue, or pre-provision accounts.",
    "Session refresh uses the token endpoint: 150 requests per 5 minutes per IP, burst 30. Reconnect must refresh the existing session.",
    "Fifty anonymous sign-ins from one IP do not fit the default limit. The stress profile is pre-provisioned for that reason.",
    "Do not stream every GPS write to every phone. Thirty live location writes fanned out over postgres changes exceed the free-tier 100 messages per second and would also leak live positions.",
    "Presence heartbeats must stay at or below 5 calls per client per 30 seconds. A 10 second heartbeat is safe.",
    "Phones should use the Data API through the pooler. Nano compute allows 60 direct Postgres connections and a pool size of 15.",
  ].join(" "),
};
