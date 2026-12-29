import { Icon } from './Icons';

export function Brand({ className = '' }: { className?: string }) {
  return (
    <a className={`brand ${className}`.trim()} href="#top" aria-label="OpenWisper home">
      <span className="brand-mark" aria-hidden="true">
        <Icon name="audio" size={20} />
      </span>
      <span className="brand-word">OpenWisper</span>
    </a>
  );
}

export function SiteHeader() {
  return (
    <header className="site-header" id="top">
      <Brand />
      <nav className="site-nav" aria-label="Page sections">
        <a href="#studio">Studio</a>
        <a href="#how-it-works">How it works</a>
        <a href="#why-free">Why free</a>
      </nav>
      <a className="header-cta" href="#studio">
        Open studio
        <Icon name="arrow-down" size={15} />
      </a>
    </header>
  );
}

export function Hero() {
  return (
    <section className="hero" aria-labelledby="hero-title">
      <div className="hero-main">
        <p className="eyebrow">Free · Open source · Runs on your device</p>
        <h1 id="hero-title">
          Say it.
          <span className="hero-accent">See it written.</span>
        </h1>
        <p className="hero-copy">
          OpenWisper is a dictation studio that turns your voice into clean, ready-to-send text.
          No account, no API key, no word meter — just talk.
        </p>
      </div>

      <aside className="hero-aside" aria-label="OpenWisper at a glance">
        <div className="stats">
          <div className="stat">
            <strong>0</strong>
            <span>accounts to create</span>
          </div>
          <div className="stat">
            <strong>0</strong>
            <span>word limits</span>
          </div>
          <div className="stat">
            <strong>100%</strong>
            <span>in your browser</span>
          </div>
        </div>
        <p className="hero-aside-note">
          Runs small speech models locally with Transformers.js.
        </p>
      </aside>
    </section>
  );
}

const STEPS = [
  {
    number: '01',
    tag: 'Speak',
    icon: 'mic' as const,
    title: 'Talk or drop a file',
    body: 'Tap the mic and talk, or drop in an audio file. Your voice is captured in this tab and never sent to a server.',
  },
  {
    number: '02',
    tag: 'Transcribe',
    icon: 'audio' as const,
    title: 'The model writes it down',
    body: 'A small speech model runs right here in your browser. The first take downloads it once; after that, it is cached for next time.',
  },
  {
    number: '03',
    tag: 'Polish',
    icon: 'copy' as const,
    title: 'Shape it, then send it',
    body: 'Pick Raw, Clean, Email, or Bullets. Edit if you like, then copy or download the text. No cloud step, no upload, no meter.',
  },
];

export function HowItWorks() {
  return (
    <section className="info-section" id="how-it-works" aria-labelledby="how-title">
      <div className="section-heading">
        <p className="section-label">How it works</p>
        <h2 id="how-title">
          From voice to <em>finished text</em>, without a single upload.
        </h2>
      </div>

      <div className="steps">
        {STEPS.map((step) => (
          <article className="step" key={step.number}>
            <div className="step-top">
              <span className="step-number">{step.number}</span>
              <span className="step-icon" aria-hidden="true">
                <Icon name={step.icon} size={19} />
              </span>
            </div>
            <p className="step-tag">{step.tag}</p>
            <h3>{step.title}</h3>
            <p className="step-body">{step.body}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

const PROMISES = [
  {
    icon: 'lock' as const,
    title: 'No account, ever',
    body: 'Open the page and press record. There is no sign-up, email, card, or trial clock to get past.',
  },
  {
    icon: 'infinity' as const,
    title: 'No word meter',
    body: 'Dictate for a short note or a whole afternoon. Nothing counts down, and no feature hides behind a paywall.',
  },
  {
    icon: 'cloud-off' as const,
    title: 'No cloud middleman',
    body: 'Audio and text stay in this tab, and your draft is saved only on this device. The one-time model download is the only network request.',
  },
];

export function PromiseSection() {
  return (
    <section className="promise-wrap" id="why-free" aria-labelledby="promise-title">
      <div className="promise">
        <div className="promise-intro">
          <p className="section-label section-label-light">The deal</p>
          <h2 id="promise-title">
            No trial. No cap. <em>No catch.</em>
          </h2>
          <p>
            Most dictation tools charge by the word or minute. OpenWisper moves the whole engine
            into your browser, so there is nothing to meter and no server bill to pass on to you.
          </p>
        </div>

        <div className="promise-list">
          {PROMISES.map((item) => (
            <div className="promise-item" key={item.title}>
              <span className="promise-icon" aria-hidden="true">
                <Icon name={item.icon} size={22} />
              </span>
              <div>
                <h3>{item.title}</h3>
                <p>{item.body}</p>
              </div>
            </div>
          ))}
        </div>

        <p className="promise-foot">
          <span>MIT licensed</span>
          <span className="promise-dot" aria-hidden="true" />
          Fork it, audit it, or host it yourself.
        </p>
      </div>
    </section>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="footer-inner">
        <div className="footer-brand">
          <Brand />
          <p>Free, private dictation for people who think out loud.</p>
        </div>
        <div className="footer-meta">
          <span>MIT licensed</span>
          <span>No tracking</span>
          <a href="#studio">
            Back to studio
            <Icon name="arrow-right" size={14} className="back-arrow" />
          </a>
        </div>
      </div>
      <p className="footer-fine">
        Runs small speech models locally with Transformers.js. OpenWisper is an
        independent open-source project and is not affiliated with Wispr Flow or OpenAI.
      </p>
    </footer>
  );
}
