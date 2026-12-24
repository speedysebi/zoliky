export default function MatchEndSummary({ state, send }) {
  const isHost = state.players.find(p => p.id === state.youId)?.isHost;
  const scoreboard = [...state.players].sort((a, b) => a.score - b.score);
  return (
    <div className="summary-screen">
      <h1>Match over</h1>
      <p className="winner">🏆 {scoreboard[0]?.name} wins with {scoreboard[0]?.score} points</p>
      <table className="score-table">
        <thead><tr><th>#</th><th>Player</th><th>Total penalty</th></tr></thead>
        <tbody>
          {scoreboard.map((p, i) => (
            <tr key={p.id} className={p.id === state.youId ? 'you-row' : ''}>
              <td>{i + 1}</td><td>{p.name}</td><td>{p.score}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">Lowest total wins.</p>
      {isHost ? (
        <div className="summary-actions">
          <button className="primary" onClick={() => send('newMatch')}>New game</button>
        </div>
      ) : (
        <p className="hint">Waiting for the host to start a new game…</p>
      )}
    </div>
  );
}
