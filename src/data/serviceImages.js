// Shared across HomeScreen's "Our Services" grid and WebProductTiles' desktop
// hero tiles, so both use the same real icons instead of Home keeping its own
// copy while the desktop tiles fell back to generic Ionicons outlines.
const SERVICE_IMAGES = {
  landPackage: require('../../assets/services/land-package.png'),
  flights: require('../../assets/services/flights.png'),
  hotels: require('../../assets/services/hotels.png'),
  groupPlanner: require('../../assets/services/group-planner.png'),
  activities: require('../../assets/services/activities.png'),
  cabs: require('../../assets/services/cabs.png'),
  tripsafe: require('../../assets/services/tripsafe.png'),
};

export default SERVICE_IMAGES;
