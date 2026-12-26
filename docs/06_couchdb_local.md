# Setting Up Local CouchDB with CouchDB Minihosting

This guide walks through setting up a local CouchDB instance using CouchDB Minihosting for development and testing purposes.

## What is CouchDB Minihosting?

CouchDB Minihosting is a set of automated scripts by Neighbourhoodie Software GmbH that simplifies CouchDB deployment. It provides:

- CouchDB instance running in Docker
- Automatic HTTPS certificates with Let's Encrypt autorenewal
- haproxy and nginx for routing
- Deployment scripts for webapp alongside CouchDB
- Full automation for common hosting tasks

## Prerequisites

- Linux VM or server (Ubuntu 24.10x64 recommended) OR macOS with Docker
- Domain name pointing to your server (for production)
- SSH key pair for server access (for production)
- Basic terminal knowledge
- Docker installed on your system

## Local Development Setup

For local development, you have several options depending on your operating system.

### Option 1: macOS with Docker Desktop (Simplest)

For macOS users, the simplest approach is to run CouchDB directly in Docker:

```bash
# Install Docker Desktop if not already installed
# Download from https://www.docker.com/products/docker-desktop/

# Run CouchDB in Docker
docker run -d --name couchdb \
  -e COUCHDB_USER=admin \
  -e COUCHDB_PASSWORD=password \
  -p 5984:5984 \
  couchdb:3
```

This gives you a fully functional CouchDB instance without the complexity of CouchDB Minihosting's full stack.

### Option 2: macOS with CouchDB Minihosting in Docker

Since CouchDB Minihosting expects a Linux environment, you can run it inside a Docker container:

```bash
# Create a Docker container with Ubuntu
docker run -it --name minihosting \
  -p 5984:5984 \
  -p 6984:6984 \
  -v $(pwd):/workspace \
  ubuntu:24.10 bash

# Inside the container, install prerequisites
apt-get update
apt-get install -y git curl docker.io

# Continue with CouchDB Minihosting setup below
```

### Option 3: Local VM with Vagrant (Cross-platform)

1. Create a `Vagrantfile`:

```ruby
Vagrant.configure("2") do |config|
  config.vm.box = "ubuntu/jammy64"
  config.vm.network "private_network", ip: "192.168.56.10"
  config.vm.provider "virtualbox" do |vb|
    vb.memory = "2048"
    vb.cpus = 2
  end
end
```

2. Start the VM:
```bash
vagrant up
vagrant ssh
```

### Option 4: Direct Local Installation (Linux only)

If you're running Linux locally, you can skip the VM/Docker setup and install directly.

## CouchDB Minihosting Installation

**Note:** If you chose Option 1 (macOS with Docker Desktop), skip to the "Configuration for eddoapp" section below.

For Options 2-4, continue with these steps:

1. Clone the CouchDB Minihosting repository:

```bash
git clone https://github.com/neighbourhoodie/couchdb-minihosting.git
cd couchdb-minihosting
```

2. Configure your domain (for local development, you can use a hosts file entry):

```bash
# Add to /etc/hosts for local development (macOS and Linux)
sudo echo "127.0.0.1 couchdb.local" >> /etc/hosts
```

3. Run the setup script:

```bash
./setup.sh
```

4. Follow the prompts to configure:
   - Domain name (e.g., `couchdb.local` for local dev)
   - CouchDB admin username
   - CouchDB admin password
   - SSL certificate (use self-signed for local)

## Configuration for eddoapp

The web client never connects to CouchDB directly. The web-api server owns the
connection through the `COUCHDB_URL`, `COUCHDB_USERNAME` and `COUCHDB_PASSWORD`
environment variables and exposes typed REST endpoints (`/api/todos`,
`/api/attachments`, `/api/changes`). Point the server at your local CouchDB and
keep CouchDB credentials out of the built JavaScript entirely.

## Verifying the Setup

1. Check CouchDB is running:

```bash
# For macOS Docker or any localhost setup
curl http://localhost:5984/

# For CouchDB Minihosting with custom domain
curl http://couchdb.local:5984/
```

Expected response:
```json
{
  "couchdb": "Welcome",
  "version": "3.x.x",
  "vendor": {
    "name": "The Apache Software Foundation"
  }
}
```

2. Access Fauxton (CouchDB web interface):
   - macOS Docker: http://localhost:5984/_utils
   - Local Minihosting: http://couchdb.local:5984/_utils
   - Production: https://your-domain.com:6984/_utils

## Security Considerations

- **Never** expose CouchDB credentials in the built client bundle; only the
  web-api server holds them
- Implement per-user databases for proper data isolation

### For local development:
- Use anonymous access databases only for testing
- Keep development databases separate from production
- Use strong admin passwords even locally
- Consider IP whitelisting if exposing ports

### For production:
- Always use HTTPS to protect session cookies
- Enable CouchDB authentication for all databases
- Configure proper CORS settings
- Implement a backend proxy for additional security
- Use per-user databases with proper access controls
- Consider implementing row-level security with design documents

## Troubleshooting

### Connection refused
- Ensure CouchDB is running: `docker ps`
- Check firewall settings
- Verify the URL in your `.env` file
- On macOS, ensure Docker Desktop is running

### Authentication failed
- Double-check username/password
- Ensure the database exists
- Check CouchDB logs: `docker logs couchdb`

### CORS issues

The easiest way to configure CORS is using the `add-cors-to-couchdb` npm package:

```bash
# Install globally
npm install -g add-cors-to-couchdb

# For local development (allows all origins)
add-cors-to-couchdb http://localhost:5984 -u admin -p password

# For specific server
add-cors-to-couchdb http://your-couchdb-server.com:5984 -u admin -p password
```

For more fine-grained control, you can still use curl commands:
```bash
# Enable CORS
curl -X PUT http://admin:password@localhost:5984/_node/_local/_config/httpd/enable_cors -d '"true"'

# Set specific origins for production (replace with your domain)
curl -X PUT http://admin:password@localhost:5984/_node/_local/_config/cors/origins -d '"https://your-app.com"'

# Enable credentials for session auth
curl -X PUT http://admin:password@localhost:5984/_node/_local/_config/cors/credentials -d '"true"'
```

Note: The npm script configures CORS with permissive settings suitable for development. For production, consider setting specific allowed origins.

### macOS-specific issues
- If using Docker Desktop, ensure it has enough allocated memory (2GB minimum)
- Check Docker Desktop settings for resource limits
- Restart Docker Desktop if containers become unresponsive

## Production Deployment

For production deployment on a VPS:

1. **Recommended VPS Providers:**
   - Hetzner Cloud CX22: €3.79/month
   - DigitalOcean Droplet: $4/month

2. **Setup Steps:**
   - Point your domain to the VPS IP
   - SSH into your server
   - Follow the CouchDB Minihosting installation steps above
   - Use Let's Encrypt for SSL certificates

3. **Monitoring:**
   - Set up basic monitoring for disk space
   - Monitor CouchDB logs
   - Consider backup strategies

## Next Steps

- Set up regular backups of your CouchDB data
- Configure replication for high availability
- Implement user authentication beyond admin access
- Consider performance tuning for larger datasets

## Resources

- [CouchDB Minihosting GitHub](https://github.com/neighbourhoodie/couchdb-minihosting)
- [CouchDB Documentation](https://docs.couchdb.org/)