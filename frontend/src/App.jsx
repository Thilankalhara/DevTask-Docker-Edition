import { useEffect, useState } from 'react';

const stages = [
  {
    number: '01',
    title: 'Verify',
    detail: 'Tests, dependency audit, and frontend production build.',
    trigger: 'Pull requests + pushes',
    icon: 'check',
  },
  {
    number: '02',
    title: 'Build images',
    detail: 'Build both containers and smoke-test the Compose stack.',
    trigger: 'After verification',
    icon: 'box',
  },
  {
    number: '03',
    title: 'Publish',
    detail: 'Push versioned images to GitHub Container Registry.',
    trigger: 'Main + version tags',
    icon: 'upload',
  },
  {
    number: '04',
    title: 'Deploy locally',
    detail: 'Build, start, and health-check the stack on this machine.',
    trigger: 'Run deploy.ps1',
    icon: 'rocket',
  },
];

function Icon({ name, size = 18 }) {
  const paths = {
    check: <path d="m5 12 4 4L19 6" />,
    box: <><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="M3 8v9l9 5 9-5V8M12 13v9" /></>,
    upload: <><path d="M12 16V4m-5 5 5-5 5 5" /><path d="M4 20h16" /></>,
    rocket: <><path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09Z" /><path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6.05 11A22 22 0 0 1 12 15Z" /><path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0m1 7v5s3.03-.55 4-2c1.08-1.62 0-5 0-5" /></>,
    pulse: <><path d="M3 12h4l3-9 4 18 3-9h4" /></>,
    branch: <><circle cx="6" cy="3" r="2" /><circle cx="6" cy="21" r="2" /><circle cx="18" cy="6" r="2" /><path d="M6 5v14m12-11a9 9 0 0 1-9 9" /></>,
    arrow: <><path d="M7 17 17 7M7 7h10v10" /></>,
    copy: <><rect x="8" y="8" width="13" height="13" rx="2" /><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" /></>,
  };

  return (
    <svg aria-hidden="true" fill="none" height={size} stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7" viewBox="0 0 24 24" width={size}>
      {paths[name]}
    </svg>
  );
}

export default function App() {
  const [apiStatus, setApiStatus] = useState('checking');
  const [repository, setRepository] = useState(() => localStorage.getItem('autodeploy.repository') || '');
  const [repositoryInput, setRepositoryInput] = useState(repository);
  const [workflowRuns, setWorkflowRuns] = useState([]);
  const [workflowRunsLoading, setWorkflowRunsLoading] = useState(false);
  const [workflowRunsError, setWorkflowRunsError] = useState('');
  const [workflowRefresh, setWorkflowRefresh] = useState(0);
  const [notice, setNotice] = useState('');
  const [noticeError, setNoticeError] = useState(false);
  const isLocalEnvironment = ['localhost', '127.0.0.1'].includes(window.location.hostname);

  useEffect(() => {
    if (!isLocalEnvironment) return undefined;

    let active = true;

    async function checkApi() {
      try {
        const response = await fetch('/api/health');
        if (!response.ok) throw new Error(`API returned ${response.status}`);
        const health = await response.json();
        if (health.status !== 'ok') throw new Error('API reported an unhealthy status');
        if (active) setApiStatus('online');
      } catch {
        if (active) setApiStatus('offline');
      }
    }

    checkApi();
    const timer = window.setInterval(checkApi, 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [isLocalEnvironment]);

  useEffect(() => {
    if (!repository) {
      setWorkflowRuns([]);
      setWorkflowRunsLoading(false);
      setWorkflowRunsError('');
      return undefined;
    }

    let active = true;
    const [owner, name] = repository.split('/');

    async function loadWorkflowRuns() {
      setWorkflowRuns([]);
      setWorkflowRunsLoading(true);
      setWorkflowRunsError('');

      try {
        const response = await fetch(
          `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/actions/runs?per_page=5`,
          { cache: 'no-store' },
        );
        if (!response.ok) {
          if (response.status === 404) throw new Error('Repository not found or it is private.');
          if (response.status === 403) throw new Error('GitHub API rate limit reached. Try again later.');
          throw new Error(`GitHub API returned ${response.status}.`);
        }

        const data = await response.json();
        if (!Array.isArray(data.workflow_runs)) throw new Error('GitHub API returned an invalid workflow run list.');
        if (active) setWorkflowRuns(data.workflow_runs);
      } catch (error) {
        if (active) {
          setWorkflowRuns([]);
          setWorkflowRunsError(error.message);
        }
      } finally {
        if (active) setWorkflowRunsLoading(false);
      }
    }

    loadWorkflowRuns();
    return () => {
      active = false;
    };
  }, [repository, workflowRefresh]);

  async function copyDeployCommand() {
    try {
      await navigator.clipboard.writeText('.\\scripts\\deploy.ps1');
      setNotice('Deploy command copied. Run it from the project folder in PowerShell.');
      setNoticeError(false);
    } catch (error) {
      setNotice(`Could not access the clipboard: ${error.message}`);
      setNoticeError(true);
    }
  }

  function saveRepository(event) {
    event.preventDefault();
    const value = repositoryInput.trim();
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value)) {
      setNotice('Enter a GitHub repository as owner/name.');
      setNoticeError(true);
      return;
    }

    try {
      localStorage.setItem('autodeploy.repository', value);
      setRepository(value);
      setWorkflowRefresh((refresh) => refresh + 1);
      setNotice('Repository saved in this browser.');
      setNoticeError(false);
    } catch (error) {
      setNotice(`Could not save this repository: ${error.message}`);
      setNoticeError(true);
    }
  }

  const apiLabel = {
    checking: 'Checking API',
    online: 'Local API healthy',
    offline: 'Local API unavailable',
  }[apiStatus];

  return (
    <main className="dashboard">
      <header className="topbar">
        <a aria-label="AutoDeploy dashboard" className="brand" href={import.meta.env.BASE_URL}>
          <span className="brand-mark"><Icon name="pulse" size={19} /></span>
          <span>auto<span className="brand-light">deploy</span></span>
        </a>
        {isLocalEnvironment && (
          <div className={`connection-pill connection-${apiStatus}`}>
            <span className="connection-dot" />
            {apiLabel}
          </div>
        )}
      </header>

      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow"><span className="eyebrow-line" /> DELIVERY CONTROL CENTER</p>
          <h1>Ship with<br /><span>confidence.</span></h1>
          <p className="hero-description">
            A complete CI/CD path from a code change to a running container.
            Automated checks, image publishing, and one-command local deploys.
          </p>
          <div className="hero-actions">
            {repository ? (
              <a className="button button-primary" href={`https://github.com/${repository}/actions`} rel="noreferrer" target="_blank">
                View GitHub Actions <Icon name="arrow" size={16} />
              </a>
            ) : (
              <a className="button button-primary" href="#connect-repository">
                Connect GitHub <Icon name="arrow" size={16} />
              </a>
            )}
            <a className="button button-secondary" href="#local-deploy">
              Local deployment
            </a>
          </div>
        </div>
        <div aria-label="Pipeline automation summary" className="hero-graphic">
          <div className="graphic-orbit orbit-outer" />
          <div className="graphic-orbit orbit-inner" />
          <div className="graphic-core"><Icon name="rocket" size={38} /></div>
          <span className="graphic-chip chip-test"><Icon name="check" size={14} /> tests</span>
          <span className="graphic-chip chip-build"><Icon name="box" size={14} /> build</span>
          <span className="graphic-chip chip-publish"><Icon name="upload" size={14} /> publish</span>
          <span className="graphic-chip chip-deploy"><span className="connection-dot" /> deploy</span>
        </div>
      </section>

      <section aria-labelledby="pipeline-title" className="section pipeline-section">
        <div className="section-heading">
          <div>
            <p className="eyebrow">AUTOMATION WORKFLOW</p>
            <h2 id="pipeline-title">From commit to container</h2>
          </div>
          <span className="workflow-badge"><span className="connection-dot" /> Workflow configured</span>
        </div>
        <div className="pipeline-track">
          {stages.map((stage, index) => (
            <article className="stage-card" key={stage.number}>
              <div className="stage-topline">
                <span className="stage-icon"><Icon name={stage.icon} size={18} /></span>
                <span className="stage-number">{stage.number}</span>
                {index < stages.length - 1 && <span aria-hidden="true" className="stage-connector" />}
              </div>
              <h3>{stage.title}</h3>
              <p>{stage.detail}</p>
              <span className="stage-trigger">{stage.trigger}</span>
            </article>
          ))}
        </div>
      </section>

      <div className="content-grid">
        <section aria-labelledby="checks-title" className="panel checks-panel">
          <div className="panel-heading">
            <div className="panel-icon"><Icon name="check" /></div>
            <div>
              <p className="eyebrow">QUALITY GATES</p>
              <h2 id="checks-title">Every change gets checked</h2>
            </div>
          </div>
          <ul className="check-list">
            <li><span className="check-mark"><Icon name="check" size={13} /></span><span><strong>Backend tests</strong><small>Node.js built-in test runner</small></span><span className="check-state">CI</span></li>
            <li><span className="check-mark"><Icon name="check" size={13} /></span><span><strong>Dependency audit</strong><small>Production dependency vulnerabilities</small></span><span className="check-state">CI</span></li>
            <li><span className="check-mark"><Icon name="check" size={13} /></span><span><strong>Frontend production build</strong><small>Vite optimized bundle</small></span><span className="check-state">CI</span></li>
            <li><span className="check-mark"><Icon name="check" size={13} /></span><span><strong>Compose smoke test</strong><small>Container health + HTTP response</small></span><span className="check-state">CI</span></li>
          </ul>
        </section>

        <section aria-labelledby="registry-title" className="panel registry-panel">
          <div className="panel-heading">
            <div className="panel-icon panel-icon-violet"><Icon name="box" /></div>
            <div>
              <p className="eyebrow">IMAGE REGISTRY</p>
              <h2 id="registry-title">GitHub Container Registry</h2>
            </div>
          </div>
          <div className="registry-address"><span className="registry-dot" /> ghcr.io / your-account / autodeploy</div>
          <p className="registry-copy">Verified images are tagged with the commit SHA. Main and version releases are also tagged <code>latest</code> and with the release version.</p>
          <div className="registry-footer"><span>Backend + frontend images</span><span className="registry-label">GHCR</span></div>
        </section>

        <section aria-labelledby="local-title" className="panel local-panel" id="local-deploy">
          <div className="panel-heading">
            <div className="panel-icon panel-icon-orange"><Icon name="rocket" /></div>
            <div>
              <p className="eyebrow">LOCAL ENVIRONMENT</p>
              <h2 id="local-title">Deploy on your machine</h2>
            </div>
          </div>
          <p className="local-copy">The deploy script builds the images, starts Compose, waits for healthy services, and checks the API.</p>
          <div className="command-box"><span className="command-prompt">&gt;_</span><code>.\scripts\deploy.ps1</code></div>
          <button className="copy-button" onClick={copyDeployCommand} type="button"><Icon name="copy" size={15} /> Copy command</button>
        </section>

        <section aria-labelledby="connect-title" className="panel connect-panel" id="connect-repository">
          <div className="panel-heading">
            <div className="panel-icon panel-icon-blue"><Icon name="branch" /></div>
            <div>
              <p className="eyebrow">LIVE WORKFLOW RUNS</p>
              <h2 id="connect-title">{repository ? 'Repository connected' : 'Connect your repository'}</h2>
            </div>
          </div>
          <p className="connect-copy">
            {repository
              ? `Showing public Actions runs for ${repository}.`
              : 'Save a public GitHub owner/repository to see its latest Actions runs here.'}
          </p>
          <form className="repository-form" onSubmit={saveRepository}>
            <label className="visually-hidden" htmlFor="repository">GitHub repository</label>
            <input id="repository" onChange={(event) => setRepositoryInput(event.target.value)} placeholder="owner/repository" value={repositoryInput} />
            <button type="submit">{repository ? 'Update' : 'Save'}</button>
          </form>
          {repository && (
            <>
              <a className="actions-link" href={`https://github.com/${repository}/actions`} rel="noreferrer" target="_blank">Open workflow runs <Icon name="arrow" size={14} /></a>
              <div className="workflow-runs">
                <div className="workflow-runs-heading">
                  <strong>Latest runs</strong>
                  <button disabled={workflowRunsLoading} onClick={() => setWorkflowRefresh((refresh) => refresh + 1)} type="button">Refresh</button>
                </div>
                {workflowRunsLoading && <p className="workflow-runs-message" role="status">Loading workflow runs…</p>}
                {workflowRunsError && <p className="workflow-runs-message workflow-runs-error" role="alert">{workflowRunsError}</p>}
                {!workflowRunsLoading && !workflowRunsError && workflowRuns.length === 0 && (
                  <p className="workflow-runs-message">No workflow runs found.</p>
                )}
                {!workflowRunsError && workflowRuns.length > 0 && (
                  <ul className="workflow-run-list">
                    {workflowRuns.map((run) => {
                      const status = (run.status === 'completed' ? run.conclusion : run.status) || 'unknown';
                      const statusClass = status.replace(/_/g, '-');

                      return (
                        <li key={run.id}>
                          <a className="workflow-run" href={run.html_url} rel="noreferrer" target="_blank">
                            <span className={`workflow-run-status status-${statusClass}`}>{status}</span>
                            <span className="workflow-run-title">{run.display_title || run.name}</span>
                            <span className="workflow-run-meta">{run.head_branch} · {new Date(run.created_at).toLocaleString()}</span>
                          </a>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </>
          )}
        </section>
      </div>

      {notice && <p className={`notice${noticeError ? ' notice-error' : ''}`} role={noticeError ? 'alert' : 'status'}>{notice}</p>}

      <footer className="footer">
        <span><span className="footer-brand">AutoDeploy</span> <span className="footer-separator">/</span> CI/CD Automation Lab</span>
        <span>GitHub Actions <span className="footer-separator">·</span> Docker <span className="footer-separator">·</span> Node.js</span>
      </footer>
    </main>
  );
}
