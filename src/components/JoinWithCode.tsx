import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";

/** For someone who opened a game they're not in: an invite code box, and the way back to their games. */
export function JoinWithCode() {
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const join = (e: FormEvent) => {
    e.preventDefault();
    navigate(`/join/${encodeURIComponent(code.trim().toUpperCase())}`);
  };
  return (
    <div className="stack join-with-code">
      <form className="row" onSubmit={join}>
        <input aria-label="Invite code" placeholder="Invite code" value={code} onChange={(e) => setCode(e.target.value)} maxLength={6} required />
        <button>Join</button>
      </form>
      <Link to="/">← Your games</Link>
    </div>
  );
}
