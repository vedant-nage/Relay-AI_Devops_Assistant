# Earlier implementation

This directory preserves the disconnected implementation that existed before
the current Express and React application. It includes the original module
layout under src. The earlier static client is preserved in frontend/legacy/public.

These files are historical reference only. They are not imported by the active
backend, served by Express, or included in the Docker image. Some modules
refer to dependencies or files that were already absent from the current
runtime. Use the active equivalents under ../src when maintaining Relay.
