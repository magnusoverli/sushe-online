function rejectDisconnectGet(_req, res) {
  return res
    .set('Allow', 'POST')
    .status(405)
    .json({ error: 'Use POST to disconnect' });
}

module.exports = { rejectDisconnectGet };
