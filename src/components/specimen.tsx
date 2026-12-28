/** One finished line, marked, with the reason it is there. Shown beside the sign-in form; the person is made up. */
export function Specimen() {
  return (
    <figure className="door__show" aria-label="Example of a tailored resume, with a made-up person">
      <div className="specimen">
        <p className="specimen__name">Jordan Avery</p>
        <p className="specimen__head">Senior Software Engineer, Northwind Pay</p>
        <ul>
          <li>
            <mark>Moved report generation to a Kafka pipeline, cutting it from 12 minutes to 90 seconds.</mark>
            <dl className="specimen__why">
              <div><dt>The job asks for</dt><dd>Event pipelines with Kafka</dd></div>
              <div><dt>Jordan had written</dt><dd>Cut report generation from 12 minutes to 90 seconds by moving it to a Kafka pipeline.</dd></div>
            </dl>
          </li>
          <li>Built a settlement service in TypeScript and PostgreSQL that handles 40,000 payouts a day.</li>
          <li>Mentored 3 engineers through their first on-call rotations.</li>
        </ul>
        <p className="specimen__head">Software Engineer, Lumen Books</p>
        <ul>
          <li>Developed React screens for the order desk used by 200 staff.</li>
          <li>Maintained Python jobs that import publisher catalogues.</li>
        </ul>
      </div>
    </figure>
  );
}
