import { useEffect } from 'react'
import { ArrowRight, ArrowUp, Github } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import TicketIntake from '../components/landing/TicketIntake'
import './landing.css'

function GitHubLink() {
  return (
    <a className="github" href="https://github.com/itsmeGl3nn/NexusDesk"
      target="_blank" rel="noopener noreferrer" aria-label="NexusDesk on GitHub (opens in a new tab)">
      <Github size={19} aria-hidden="true" />
      <span>GitHub</span>
    </a>
  )
}

export default function LandingPage({ signedIn }: { signedIn: boolean }) {
  const destination = signedIn ? '/dashboard' : '/try/tickets'
  const { hash } = useLocation()

  // A direct fragment URL can resolve before React has mounted its target.
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView()
  }, [hash])

  return (
    <div className="landing" id="top">
      <header className="wrap">
        <a href="#top" className="brand" aria-label="NexusDesk home">
          <svg viewBox="0 0 40 38" fill="currentColor" aria-hidden="true">
            <path d="M3 6a4 4 0 0 1 4-4h5a5 5 0 0 1 4.2 2.3l20 30H28a5.5 5.5 0 0 1-4.6-2.4L3 2.3Z" />
            <path d="M3 7.9v22.4a4 4 0 0 0 4 4h5.5V22Z" />
            <path d="M37 28 20.2 2.8H33a4 4 0 0 1 4 4Z" opacity=".64" />
          </svg>
          NexusDesk
        </a>
        <nav>
          <a href="#ai">AI assistance</a>
          <a href="#handoff">Team workflow</a>
        </nav>
        <div className="header-actions">
          <GitHubLink />
          <Link className="action" to={destination} reloadDocument={!signedIn}>
            {signedIn ? 'Dashboard' : 'Open workspace'} <ArrowRight aria-hidden="true" />
          </Link>
        </div>
      </header>
      <main>
        <TicketIntake signedIn={signedIn} />
        <section className="wrap secondary" id="handoff">
          <div>
            <h2>Make the next handoff easier.</h2>
            <p className="intro">
              See the latest update, the response deadline and what’s already been tried. The audit log keeps a record of each change.
            </p>
            <Link className="action" to={destination} reloadDocument={!signedIn}>
              {signedIn ? 'Open dashboard' : 'Open the workspace'} <ArrowRight aria-hidden="true" />
            </Link>
          </div>
          <div>
            <div className="activity-title">Team workflow</div>
            <ol className="activity">
              <li>
                <span>01</span>
                <div>
                  <h3>Take ownership</h3>
                  <p>Assign the ticket to yourself and set a response deadline.</p>
                </div>
              </li>
              <li>
                <span>02</span>
                <div>
                  <h3>Track the conversation</h3>
                  <p>Keep notes and simulated calls alongside the original request.</p>
                </div>
              </li>
              <li>
                <span>03</span>
                <div>
                  <h3>Record the resolution</h3>
                  <p>Describe what worked before closing the ticket.</p>
                </div>
              </li>
            </ol>
          </div>
        </section>
      </main>
      <footer className="wrap">
        <strong>NexusDesk</strong>
        <GitHubLink />
        <a href="#top">Back to top <ArrowUp size={17} aria-hidden="true" /></a>
      </footer>
    </div>
  )
}
