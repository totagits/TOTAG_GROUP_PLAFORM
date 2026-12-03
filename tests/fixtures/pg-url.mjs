export function testPostgresUrl(endpoint, username, fixtureCredential) {
  const connection = new URL(endpoint);
  connection.username = username;
  connection.password = fixtureCredential;
  return connection.href;
}
