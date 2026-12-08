import styles from "./page.module.css";

export default function Home() {
  return (
    <main className={styles.main}>
      <h1 className={styles.title}>Playbill</h1>
      <div className={styles.card}>
        <h2 className={styles.cardTitle}>CSS Modules Working</h2>
        <p className={styles.cardText}>
          This uses CSS variables, nesting (via native CSS), color-mix(),
          and media queries — all without Tailwind or Sass.
        </p>
      </div>
    </main>
  );
}
