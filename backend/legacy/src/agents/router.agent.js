// Only these literal, argument-free checks can be scheduled. No generated shell.
const catalog = [
  ['Docker','docker ps','show running containers','list containers','show containers'],
  ['Docker','docker images','list docker images','show images'],
  ['Git','git status --short','git status','show git status','working tree'],
  ['Git','git log -5 --oneline','git log','recent commits','show recent commits'],
  ['Git','git branch --show-current','current branch','show current branch'],
  ['Kubernetes','kubectl get pods','show pods','list pods','get pods'],
  ['Kubernetes','kubectl get nodes','list nodes','show nodes'],
  ['Kubernetes','kubectl get services','list services','show services'],
  ['Kubernetes','kubectl get deployments','show deployments','list deployments'],
  ['AWS','aws s3 ls','list s3 buckets','show s3 buckets'],
  ['AWS','aws ec2 describe-instances --query Reservations[].Instances[].State.Name --output text','ec2 states','list ec2 states']
];
function checks(aws=false) {
  return catalog.filter(([agent])=>aws || agent!=='AWS')
    .map(([agent,command,...aliases])=>({agent,command,aliases}));
}
function plan(message,aws=false) {
  const key=message.trim().toLowerCase().replace(/\s+/g,' ').replace(/[?.!]$/,'');
  return checks(aws).find(item=>item.command.toLowerCase()===key || item.aliases.includes(key));
}
module.exports={checks,plan};
