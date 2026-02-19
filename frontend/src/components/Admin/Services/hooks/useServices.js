import { useState, useCallback } from 'react';
import axios from 'axios';
import { useSelector } from 'react-redux';

/**
 * Custom hook for managing services in the admin panel.
 * Handles CRUD, bulk operations, version history, alerts, and retry mechanisms.
 */
export const useServices = () => {
  const { currentUser } = useSelector((state) => state.user);
  
  // State for the list of services
  const [services, setServices] = useState([]);
  // Loading states for different operations
  const [loading, setLoading] = useState({
    table: true,
    operation: false,
    bulk: false,
    history: false,
  });
  // Alert state for user feedback
  const [alert, setAlert] = useState({
    show: false,
    message: '',
    type: 'success',
    duration: 5000,
  });

  /**
   * Retry mechanism for failed requests
   */
  const retryOperation = useCallback(async (operation, maxRetries = 3) => {
    let retries = 0;
    while (retries < maxRetries) {
      try {
        return await operation();
      } catch (error) {
        retries++;
        if (retries === maxRetries) throw error;
        await new Promise(resolve => setTimeout(resolve, 1000 * retries));
      }
    }
  }, []);

  /**
   * Get axios config with proper authentication headers
   */
  const getAxiosConfig = useCallback(() => {
    const token = currentUser?.token || localStorage.getItem('token');
    return {
      headers: {
        'Authorization': `Bearer ${token}`,
      },
      withCredentials: true,
    };
  }, [currentUser]);

  /**
   * Show alert with message, type, and duration.
   */
  const showAlert = useCallback((message, type = 'success', duration = 5000) => {
    setAlert({ show: true, message, type, duration });
    const timer = setTimeout(() => {
      setAlert(prev => ({ ...prev, show: false }));
    }, duration);
    return () => clearTimeout(timer);
  }, []);

  /**
   * Fetch services from API with optional filters.
   */
  const fetchServices = useCallback(
    async (params = {}) => {
      try {
        setLoading(prev => ({ ...prev, table: true }));
        const { data } = await axios.get('/api/services', {
          params,
          ...getAxiosConfig(),
        });
        
        let servicesArray = [];
        if (data?.results && Array.isArray(data.results)) {
          servicesArray = data.results;
        } else if (data?.data?.services && Array.isArray(data.data.services)) {
          servicesArray = data.data.services;
        } else if (data?.services && Array.isArray(data.services)) {
          servicesArray = data.services;
        } else if (Array.isArray(data)) {
          servicesArray = data;
        }

        // Normalize Django snake_case to Frontend camelCase/Mongo-style _id
        const normalized = servicesArray.map(s => ({
          ...s,
          _id: s.id || s._id,
          shortDescription: s.short_description || s.shortDescription,
          fullDescription: s.full_description || s.fullDescription || s.description,
          isPublished: s.is_published !== undefined ? s.is_published : s.isPublished,
          isFeatured: s.is_featured !== undefined ? s.is_featured : s.isFeatured,
        }));
        
        setServices(normalized);
      } catch (err) {
        console.error('Error fetching services:', err);
        showAlert(
          `Failed to load services: ${err.response?.data?.message || err.message}`,
          'failure'
        );
      } finally {
        setLoading(prev => ({ ...prev, table: false }));
      }
    },
    [showAlert, getAxiosConfig]
  );

  /**
   * Create a new service
   */
  const createService = useCallback(async (serviceData) => {
    return retryOperation(async () => {
      try {
        setLoading(prev => ({ ...prev, operation: true }));
        
        // Map back to snake_case for Django
        const payload = {
          ...serviceData,
          short_description: serviceData.shortDescription,
          full_description: serviceData.fullDescription || serviceData.description,
          is_published: serviceData.isPublished,
          is_featured: serviceData.isFeatured,
        };

        const { data } = await axios.post('/api/services', payload, {
          ...getAxiosConfig(),
          headers: { 'Content-Type': 'application/json', ...(getAxiosConfig().headers || {}) }
        });
        
        const raw = data?.data?.service || data?.service || data;
        const normalizedItem = {
          ...raw,
          _id: raw.id || raw._id,
          shortDescription: raw.short_description || raw.shortDescription,
          fullDescription: raw.full_description || raw.fullDescription,
        };
        
        setServices(prev => [normalizedItem, ...prev]);
        showAlert('Service created successfully');
        return normalizedItem;
      } catch (error) {
        console.error('Create failed:', error);
        showAlert(`Create failed: ${error.response?.data?.message || error.message}`, 'failure');
        throw error;
      } finally {
        setLoading(prev => ({ ...prev, operation: false }));
      }
    });
  }, [retryOperation, getAxiosConfig, showAlert]);

  /**
   * Update an existing service
   */
  const updateService = useCallback(async (id, serviceData) => {
    return retryOperation(async () => {
      try {
        setLoading(prev => ({ ...prev, operation: true }));
        
        // Map back to snake_case for Django
        const payload = {
          ...serviceData,
          short_description: serviceData.shortDescription,
          full_description: serviceData.fullDescription || serviceData.description,
          is_published: serviceData.isPublished,
          is_featured: serviceData.isFeatured,
        };

        const { data } = await axios.put(`/api/services/${id}`, payload, getAxiosConfig());
        
        const raw = data?.data?.service || data?.service || data;
        const normalizedItem = {
          ...raw,
          _id: raw.id || raw._id,
          shortDescription: raw.short_description || raw.shortDescription,
          fullDescription: raw.full_description || raw.fullDescription,
        };

        setServices(prev => prev.map(s => ((s._id === id || s.id === id) ? normalizedItem : s)));
        showAlert('Service updated successfully');
        return normalizedItem;
      } catch (error) {
        console.error('Update failed:', error);
        showAlert(`Update failed: ${error.response?.data?.message || error.message}`, 'failure');
        throw error;
      } finally {
        setLoading(prev => ({ ...prev, operation: false }));
      }
    });
  }, [retryOperation, getAxiosConfig, showAlert]);

  /**
   * Delete a service
   */
  const deleteService = useCallback(async (id) => {
    return retryOperation(async () => {
      try {
        setLoading(prev => ({ ...prev, operation: true }));
        await axios.delete(`/api/services/${id}`, getAxiosConfig());
        setServices(prev => prev.filter(s => (s._id !== id && s.id !== id)));
        showAlert('Service deleted successfully');
        return true;
      } catch (error) {
        console.error('Delete failed:', error);
        showAlert(`Delete failed: ${error.response?.data?.message || error.message}`, 'failure');
        throw error;
      } finally {
        setLoading(prev => ({ ...prev, operation: false }));
      }
    });
  }, [retryOperation, getAxiosConfig, showAlert]);

  return {
    services,
    loading,
    alert,
    fetchServices,
    deleteService,
    createService,
    updateService,
    showAlert,
  };
};
