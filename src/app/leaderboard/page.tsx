import { LocalTime } from "@/components/local-time";
import { archetypeLabel, bookedLabel, callTypeLabel, difficultyLabel, formatScore } from "@/lib/labels";
import { leaderboard } from "@/lib/sessions";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata = {
  title: "Leaderboard · Setter Practice",
};

export default async function LeaderboardPage() {
  let data: Awaited<ReturnType<typeof leaderboard>> | null = null;
  let unavailable = false;
  try {
    data = await leaderboard();
  } catch {
    unavailable = true;
  }

  return (
    <main className="wrap">
      <h1>Leaderboard</h1>
      <p className="lede">Recent practice calls, and each setter&apos;s average score. Six or higher is the live-lead bar on this scorecard.</p>
      {unavailable || !data ? (
        <p className="alert" role="alert">
          The practice log is unavailable right now.
        </p>
      ) : data.recent.length === 0 ? (
        <section className="panel">
          <p className="empty">No practice calls yet. The first scorecard lands here.</p>
        </section>
      ) : (
        <>
          <section className="panel">
            <h2>Setters</h2>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Setter</th>
                    <th>Average</th>
                    <th>Scored</th>
                    <th>Booked</th>
                    <th>Calls</th>
                  </tr>
                </thead>
                <tbody>
                  {data.setters.map((setter) => (
                    <tr key={setter.setterName}>
                      <td>{setter.setterName}</td>
                      <td>{formatScore(setter.average)}</td>
                      <td>{setter.scoredCalls}</td>
                      <td>{setter.bookedCalls}</td>
                      <td>{setter.calls}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section className="panel">
            <h2>Recent calls</h2>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Setter</th>
                    <th>Difficulty</th>
                    <th>Prospect</th>
                    <th>Call</th>
                    <th>Score</th>
                    <th>Booked</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recent.map((session, index) => {
                    const level = Number(session.difficulty);
                    return (
                      <tr key={`${session.createdAt}-${index}`}>
                        <td>
                          <LocalTime iso={session.createdAt} />
                        </td>
                        <td>{session.setterName}</td>
                        <td>
                          {session.difficulty}
                          {Number.isInteger(level) ? ` · ${difficultyLabel(level)}` : ""}
                        </td>
                        <td>{archetypeLabel(session.archetype)}</td>
                        <td>{callTypeLabel(session.callType)}</td>
                        <td>{formatScore(session.overall)}</td>
                        <td>{bookedLabel(session.booked)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </main>
  );
}
