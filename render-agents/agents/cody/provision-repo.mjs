const organization = "reignsystemsai";
const topic = "reign-coding-approved";

export async function provisionPrivateRepository(name, ticketId, github) {
  const fullName = organization + "/" + name.toLowerCase();
  const path = "/repos/" + fullName;
  const marker = "Provisioned by Reign for Helix ticket " + ticketId;
  let repository;
  try {
    repository = await github(path);
  } catch (error) {
    if (error.status !== 404) throw error;
    const owner = await github("/user");
    if (owner.login?.toLowerCase() !== organization) {
      throw new Error("The GitHub credential does not belong to " + organization + ".");
    }
    repository = await github("/user/repos", {
      method: "POST",
      body: JSON.stringify({ name, private: true, auto_init: true, description: marker }),
    });
  }
  if (repository.private !== true || repository.full_name?.toLowerCase() !== fullName ||
      repository.description !== marker || !repository.default_branch) {
    throw new Error("GitHub did not confirm a private repository created for this ticket.");
  }

  const { names } = await github(path + "/topics");
  if (!names.includes(topic)) {
    const updated = await github(path + "/topics", {
      method: "PUT", body: JSON.stringify({ names: [...names, topic] }),
    });
    if (!updated.names?.includes(topic)) throw new Error("GitHub did not confirm the repository allowlist entry.");
  }

  return repository;
}
