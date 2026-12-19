export default async () => {
  return new Response(
    JSON.stringify({
      status: 'ok',
      service: 'elisa-voice-netlify',
      timestamp: Date.now(),
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }
  );
};
