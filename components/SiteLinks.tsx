import { checkSites } from "@/lib/crosscheck";
import { SITE_NAME, siteSearchUrl, siteUrl } from "@/lib/sites";
import type { MovieRow, Site } from "@/lib/types";

const SHORT_NAME: Record<Site, string> = { ...SITE_NAME, rt: "RT" };

/** Odkazy do všetkých databáz; farba hovorí, či patria tomu istému filmu. */
export function SiteLinks({ row }: { row: MovieRow }) {
  return (
    <div className="sites">
      {checkSites(row).map(({ site, id, state, note }) => {
        const url = site === "csfd" ? row.csfdLink : id && siteUrl(site, id);
        // Zahraničné databázy film pod českým názvom často nenájdu.
        const title = (site !== "csfd" && row.otherTitles?.[0]) || row.title;
        return (
          <a
            key={site}
            className={`site site-${state}`}
            href={url || siteSearchUrl(site, title)}
            rel="noreferrer"
            target="_blank"
            title={`${SITE_NAME[site]}: ${note}${url ? "" : " – hľadať"}`}
          >
            {SHORT_NAME[site]}
            <span className="sr-only">: {note}</span>
          </a>
        );
      })}
    </div>
  );
}
