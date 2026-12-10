type ComingSoonProps = {
  pageName: string;
};

// Placeholder for a page that is not built yet. Its slice replaces it in the router.
export function ComingSoon({ pageName }: ComingSoonProps) {
  return (
    <main className="coming-soon">
      <h1>{pageName}: coming soon</h1>
    </main>
  );
}
