'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

const storySteps = [
  {
    number: '01',
    label: 'THE MODEL',
    title: 'Start with your .stl.',
    description: 'Bring your idea as a 3D file. Upload it and get it ready for a real-world print.',
    note: 'YOUR DESIGN, READY TO BUILD',
  },
  {
    number: '02',
    label: 'THE QUOTE',
    title: 'Know the price first.',
    description: 'See a clear estimate based on your model and filament before you place an order.',
    note: 'CLEAR PRICING. NO GUESSWORK.',
  },
  {
    number: '03',
    label: 'THE PRINT',
    title: 'Watch it take shape.',
    description: 'Follow your print through the queue, then get it delivered or ready for pickup.',
    note: 'FROM THE QUEUE TO YOUR HANDS',
  },
];

export default function LandingPage() {
  const [activeStory, setActiveStory] = useState(0);

  useEffect(() => {
    const steps = document.querySelectorAll<HTMLElement>('[data-story-step]');
    const observer = new IntersectionObserver(
      (entries) => {
        const currentStep = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];

        if (currentStep) {
          const storyStep = currentStep.target.getAttribute('data-story-step');
          if (storyStep !== null) {
            setActiveStory(Number(storyStep));
          }
        }
      },
      { rootMargin: '-38% 0px -38% 0px', threshold: 0 },
    );

    steps.forEach((step) => observer.observe(step));
    return () => observer.disconnect();
  }, []);

  const activeStep = storySteps[activeStory];

  return (
    <div className="landing-page">
      <div className="landing-grid" aria-hidden="true" />

      <header className="landing-header">
        <Link href="/" className="landing-brand" aria-label="VajraX home">
          <img src="/vaj_com_logo.jpg" alt="" className="landing-brand-mark" />
          <span className="landing-brand-name">VAJRAX<span> / COMMERCIAL</span></span>
        </Link>

        <nav className="landing-nav" aria-label="Main navigation">
          <Link href="#process" className="landing-nav-link">How it works</Link>
          <Link href="/orders/lookup" className="landing-nav-link">Track order</Link>
          <Link href="/profile" className="landing-nav-account">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
              <circle cx="12" cy="8" r="3.5" />
              <path d="M5 20c.7-3.2 3.2-5 7-5s6.3 1.8 7 5" />
            </svg>
            <span>Account</span>
          </Link>
        </nav>
      </header>

      <main>
        <section className="landing-hero" aria-labelledby="hero-title">
          <div className="landing-copy">
            <h1 id="hero-title">
              From digital
              <br />
              <span>to tangible.</span>
            </h1>

            <p className="landing-description">
              Upload your .stl file, get pricing and let us bring it to life
            </p>

            <div className="landing-actions">
              <Link href="/slicer" className="landing-primary-action">
                Start a print
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none">
                  <path d="M3.5 10h12m-5-5 5 5-5 5" />
                </svg>
              </Link>
              <Link href="/orders/lookup" className="landing-secondary-action">
                Track an order
              </Link>
            </div>

            <div className="landing-assurance">
              <span>INSTANT QUOTE</span>
              <i aria-hidden="true" />
              <span>PRECISION PRINTS</span>
              <i aria-hidden="true" />
              <span>LIVE ORDER TRACKING</span>
            </div>
          </div>

          <div className="landing-visual">
            <div className="landing-visual-heading">
              <span>VAJRAX / OBJECT STUDY</span>
              <span>NO. 001</span>
            </div>
            <svg
              className="hero-object-art"
              viewBox="0 0 600 470"
              role="img"
              aria-label="Faceted 3D printed object shown as an isometric model"
            >
              <defs>
                <pattern id="object-grid" width="38" height="38" patternUnits="userSpaceOnUse">
                  <path d="M38 0H0V38" fill="none" stroke="currentColor" strokeOpacity=".12" />
                </pattern>
                <linearGradient id="object-face" x1="0" x2="1" y1="0" y2="1">
                  <stop offset="0" stopColor="#315b3b" />
                  <stop offset="1" stopColor="#14291b" />
                </linearGradient>
              </defs>
              <path className="object-grid" d="M40 95h520v300H40z" fill="url(#object-grid)" />
              <g className="object-shape" stroke="currentColor" strokeLinejoin="round">
                <path d="m300 80 132 75-132 76-132-76z" fill="#315b3b" />
                <path d="M168 155 300 231v154l-132-77z" fill="#14291b" />
                <path d="m432 155-132 76v154l132-77z" fill="url(#object-face)" />
                <path d="m186 166 114 66 114-66M186 188l114 66 114-66M186 210l114 66 114-66M186 232l114 66 114-66M186 254l114 66 114-66M186 276l114 66 114-66" fill="none" strokeOpacity=".62" />
                <path d="m300 231v154M168 155l132 76 132-76" fill="none" strokeOpacity=".8" />
              </g>
              <path className="object-shadow" d="m120 390 180-104 180 104-180 62z" />
              <path className="object-crosshair" d="M300 44v26m0 338v22M132 155h24m288 0h24" />
            </svg>
            <div className="landing-visual-caption">
              <span className="caption-indicator" />
              <div>
                <strong>Designed to be made.</strong>
                <span>Every detail, layer by layer.</span>
              </div>
              <span className="caption-mark">VX—01</span>
            </div>
          </div>
        </section>

        <section id="process" className="landing-story" aria-label="Your print, from file to finished object">
          <div className="landing-story-steps">
            {storySteps.map((step, index) => (
              <article
                className={`landing-story-step${activeStory === index ? ' is-active' : ''}`}
                data-story-step={index}
                key={step.number}
                aria-current={activeStory === index ? 'step' : undefined}
              >
                <p className="story-step-label">
                  <span>{step.number}</span>
                  {step.label}
                </p>
                <h2>{step.title}</h2>
                <p className="story-step-description">{step.description}</p>
                {index === storySteps.length - 1 ? (
                  <Link href="/slicer" className="story-step-action">
                    Bring your idea to life
                    <span aria-hidden="true">↗</span>
                  </Link>
                ) : (
                  <span className="story-step-cue">SCROLL TO EXPLORE <span aria-hidden="true">↓</span></span>
                )}
              </article>
            ))}
          </div>

          <aside className={`landing-story-art stage-${activeStory}`} aria-label={`${activeStep.label}: ${activeStep.note}`}>
            <div className="story-art-heading">
              <span>THE VAJRAX PROCESS</span>
              <span>{activeStep.number} / 03</span>
            </div>
            <div className="story-art-scene" aria-hidden="true">
              {activeStory === 0 ? (
                <svg className="story-model-art" viewBox="0 0 560 460">
                  <path className="story-floor" d="M70 330 280 210l210 120-210 122z" />
                  <path className="story-model-face" d="m280 62 112 64-112 65-112-65z" />
                  <path className="story-model-face story-model-side" d="M168 126 280 191v128l-112-64z" />
                  <path className="story-model-face story-model-front" d="m392 126-112 65v128l112-64z" />
                  <path className="story-model-lines" d="m168 158 112 65 112-65M168 190l112 65 112-65M168 222l112 65 112-65M168 254l112 65 112-65M280 191v128" />
                  <circle className="story-model-point" cx="280" cy="62" r="5" />
                </svg>
              ) : activeStory === 1 ? (
                <div className="story-quote-card">
                  <div className="quote-card-top">
                    <span>PRINT ESTIMATE</span>
                    <span className="quote-card-status">READY</span>
                  </div>
                  <div className="quote-card-model">
                    <span className="quote-model-icon" aria-hidden="true">
                      <i /><i /><i />
                    </span>
                    <span>your-model.stl</span>
                    <span>STL FILE</span>
                  </div>
                  <div className="quote-card-rule" />
                  <div className="quote-card-line"><span>Material</span><strong>Filament used</strong></div>
                  <div className="quote-card-line"><span>Print time</span><strong>Estimated</strong></div>
                  <div className="quote-card-total"><span>YOUR PRICE</span><strong>Calculated before checkout</strong></div>
                </div>
              ) : (
                <svg className="story-finished-art" viewBox="0 0 560 460">
                  <path className="story-floor" d="m80 350 200-115 200 115-200 116z" />
                  <path className="finished-top" d="m280 86 110 64-110 64-110-64z" />
                  <path className="finished-left" d="M170 150 280 214v139l-110-64z" />
                  <path className="finished-right" d="m390 150-110 64v139l110-64z" />
                  <path className="finished-layers" d="m170 185 110 64 110-64M170 220l110 64 110-64M170 255l110 64 110-64M280 214v139" />
                  <path className="finished-spark" d="m430 98 7 15 16 2-12 11 3 16-14-8-14 8 3-16-12-11 16-2z" />
                </svg>
              )}
            </div>
            <div className="story-art-caption">
              <span className="caption-indicator" />
              <span>{activeStep.note}</span>
            </div>
          </aside>
        </section>
      </main>
    </div>
  );
}
