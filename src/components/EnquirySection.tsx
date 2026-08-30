import { useCallback, useEffect, useRef } from "react";
import { makeFunctionReference } from "convex/server";
import { siteConfig } from "../site.config";
import { getConvexHttpClient, siteId } from "../lib/convex";
import { EnquiryForm } from "./EnquiryForm";

// The shared backend's contact-form mutation (convex/README.md) is deployed
// outside this repo, so it is referenced by function path rather than through
// generated api types.
const submitInquiry = makeFunctionReference<"mutation">("siteSubmissions:submitInquiry");

// Shared across both the cinematic and plain site variants (see
// src/types/site-config.ts) — enquirySection, businessName, and contact all
// live on the common base of SiteConfig, so this needs no variant branch.
export function EnquirySection() {
  const { enquirySection, businessName, contact } = siteConfig;
  const sectionRef = useRef<HTMLDivElement>(null);

  const handleSubmit = useCallback(
    async (values: { name: string; email: string; phone: string; enquiryType: string; message: string }) => {
      const client = getConvexHttpClient();
      if (!client || !siteId) throw new Error(enquirySection.disconnectedMessage);
      try {
        await client.mutation(submitInquiry, { siteId, ...values });
      } catch {
        throw new Error(enquirySection.disconnectedMessage);
      }
    },
    [enquirySection.disconnectedMessage],
  );

  useEffect(() => {
    const element = sectionRef.current;
    if (!element || typeof IntersectionObserver === "undefined") {
      element?.classList.add("is-visible");
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => { if (entries[0]?.isIntersecting) element.classList.add("is-visible"); },
      { threshold: 0.2 },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <section id={enquirySection.id} ref={sectionRef} className="enquiry-section">
      <div className="enquiry-grid">
        <div className="enquiry-intro">
          <p className="eyebrow">{enquirySection.eyebrow}</p>
          <h2>{enquirySection.heading}</h2>
          <p className="muted">{enquirySection.body}</p>
          {contact.address && <p className="muted">{contact.address}</p>}
          {contact.hours && <p className="muted">{contact.hours}</p>}
        </div>
        <div className="enquiry-form">
          <EnquiryForm onSubmit={handleSubmit} />
        </div>
      </div>
      <footer className="site-footer">
        <div className="site-footer__grid">
          <div><strong>{businessName}</strong></div>
          <div>
            {contact.phone && <p className="muted">{contact.phone}</p>}
            {contact.email && <p className="muted"><a href={`mailto:${contact.email}`}>{contact.email}</a></p>}
          </div>
        </div>
      </footer>
    </section>
  );
}
