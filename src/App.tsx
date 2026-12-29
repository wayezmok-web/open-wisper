import {
  Hero,
  HowItWorks,
  PromiseSection,
  SiteFooter,
  SiteHeader,
} from './components/Landing';
import { Studio } from './components/Studio';

export default function App() {
  return (
    <>
      <a className="skip-link" href="#studio">
        Skip to studio
      </a>
      <SiteHeader />
      <main>
        <Hero />
        <Studio />
        <HowItWorks />
        <PromiseSection />
      </main>
      <SiteFooter />
    </>
  );
}
