import Link from "next/link";
import { PageHead } from "@/components/ui/page-head";
import type { PageContext } from "@/lib/page";
import { href, PENDING } from "@/lib/routes";

export function BlogPage({ locale, t }: PageContext) {
  const { title, lead, posts } = t.blog;
  return (
    <>
      <PageHead title={title} lead={lead} className="pb-[clamp(44px,5vw,72px)]" />
      <div className="wrap pb-section">
        {posts.map((post, index) => (
          <Link
            key={post.title}
            className="post-link last:border-b last:border-rule-strong"
            href={index === 0 ? href(locale, "pageNumbers") : PENDING.post}
          >
            <h2>{post.title}</h2>
            <p>{post.summary}</p>
          </Link>
        ))}
      </div>
    </>
  );
}
